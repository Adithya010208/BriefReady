import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),build=new URL('.ui-build/',root),dist=new URL('dist/',root);
const html=await readFile(new URL('index.html',build),'utf8');
const script=html.match(/<script[^>]+src="\.\/quick\.js"[^>]*><\/script>/)?.[0];
const stylesheet=html.match(/<link[^>]+href="\.\/[^"]+\.css"[^>]*>/)?.[0];
if(!script||!stylesheet)throw Error('Vite did not emit the expected entry assets.');
const cssName=stylesheet.match(/href="\.\/([^"]+)"/)[1];
const [js,css]=await Promise.all([readFile(new URL('quick.js',build),'utf8'),readFile(new URL(cssName,build),'utf8')]);
const redistributions={
  'React':'react','React DOM':'react-dom','Lucide':'lucide-react','Newsreader':'@fontsource/newsreader',
  'IBM Plex Sans':'@fontsource/ibm-plex-sans','JetBrains Mono':'@fontsource/jetbrains-mono'
};
const notices=(await Promise.all(Object.entries(redistributions).map(async ([name,path])=>
  name+'\n'+(await readFile(new URL('node_modules/'+path+'/LICENSE',root),'utf8')).trim()
))).join('\n\n');
await mkdir(dist,{recursive:true});
await writeFile(new URL('index.html',dist),html.replace('./'+cssName,'./quick.css'));
await copyFile(new URL('quick.js',build),new URL('quick.js',dist));
await writeFile(new URL('quick.css',dist),css);
await writeFile(new URL('THIRD-PARTY-NOTICES.txt',dist),notices+'\n');
const standalone=html.replace(script,()=>'<script type="module">'+js.replace(/<\/script/gi,'<\\/script')+'</script>')
  .replace(stylesheet,()=>'<style>'+css+'</style>')
  .replace(/<\/body>(?=\s*<\/html>\s*$)/i,()=>'<script type="text/plain" id="third-party-notices">'+notices.replace(/<\/script/gi,'<\\/script')+'</script></body>');
await writeFile(new URL('../BriefReady.html',root),standalone);
