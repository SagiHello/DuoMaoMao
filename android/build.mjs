// Dependency-light macOS/Linux build with the official Android 36 SDK tools.
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, chmodSync} from 'node:fs'
import {join, resolve, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {randomBytes, createHash} from 'node:crypto'

const root=dirname(dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
const release=join(root,'release')
const cache=join(release,'android-sdk-cache')
const sdk=process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
const tools=sdk ? join(sdk,'build-tools','36.0.0') : join(cache,'tools','android-16')
const platform=join(sdk ? join(sdk,'platforms') : join(cache,'platform'),'android-36','android.jar')
const java=process.env.JAVA_HOME || join(cache,'zulu','Contents','Home')
const env={...process.env,JAVA_HOME:java,PATH:join(java,'bin')+':'+process.env.PATH}
const run=(tool,...args)=>execFileSync(tool,args,{env,stdio:'inherit'})
const android=(tool,...args)=>run(join(tools,tool),...args)
for(const f of [platform,join(tools,'aapt2'),join(java,'bin','javac')]){
  if(!existsSync(f))throw Error('Missing '+f+'. Set ANDROID_HOME and JAVA_HOME.')
}
const manifest='android/AndroidManifest.xml'
const version=readFileSync(manifest,'utf8').match(/android:versionName="([0-9.]+)"/)[1]
const name='DuoMaoMao-'+version+'.apk'
const keys=resolve(process.env.DUOMAO_SIGNING_DIR || '.android-signing')
const store=join(keys,'duomaomao.p12')
const password=join(keys,'store.pass')
const alias='duomaomao'
mkdirSync(release,{recursive:true})
const work=mkdtempSync(join(release,'apk-build-'))
const file=(...parts)=>join(work,...parts)
const classes=file('classes')
const dex=file('dex')
for(const dir of [classes,dex])mkdirSync(dir)
run(process.execPath,'android/bundle.mjs',file('assets'))
android('aapt2','compile','--dir','android/res','-o',file('resources.zip'))
android('aapt2','link','-I',platform,'--manifest',manifest,'-A',file('assets'),
        '-o',file('resources.apk'),file('resources.zip'))
run('javac','-encoding','UTF-8','-source','8','-target','8','-bootclasspath',
    platform+':'+join(tools,'core-lambda-stubs.jar'),'-d',classes,
    'android/src/io/github/sagihello/duomaomao/GameActivity.java')
run('jar','cf',file('classes.jar'),'-C',classes,'.')
android('d8','--release','--min-api','26','--lib',platform,'--output',dex,file('classes.jar'))
run('zip','-q','-j',file('resources.apk'),join(dex,'classes.dex'))
android('zipalign','-f','4',file('resources.apk'),file('aligned.apk'))

// A new identity is never generated implicitly, even on a fresh clone.
if(process.argv.includes('--init-key')){
  if(existsSync(store)||existsSync(password))throw Error('Signing identity already exists. Omit --init-key.')
  mkdirSync(keys,{recursive:true,mode:0o700})
  writeFileSync(password,randomBytes(36).toString('base64')+'\n',{flag:'wx',mode:0o600})
  run('keytool','-genkeypair','-storetype','PKCS12','-keystore',store,'-alias',alias,
      '-keyalg','RSA','-keysize','3072','-validity','20000','-dname','CN=DuoMaoMao, O=SagiHello',
      '-storepass:file',password,'-keypass:file',password,'-noprompt')
  chmodSync(store,0o600)
}
if(!existsSync(store)||!existsSync(password))throw Error('Restore your signing identity or use --init-key for a first release.')
const apk=file(name)
android('apksigner','sign','--ks',store,'--ks-key-alias',alias,'--ks-pass','file:'+password,
        '--v4-signing-enabled','false','--out',apk,file('aligned.apk'))
android('apksigner','verify','--verbose','--print-certs',apk)
android('zipalign','-c','4',apk)
run(process.execPath,'android/verify.mjs',apk)
const checksum=createHash('sha256').update(readFileSync(apk)).digest('hex')
copyFileSync(apk,join(release,name))
writeFileSync(join(release,name+'.sha256'),checksum+'  '+name+'\n')
console.log('APK:',join(release,name),'SHA-256:',checksum)
