import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Script} from 'node:vm';
import {handle} from '../src/worker.js';
import {connectClient} from '../src/linking.js';
const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
const wrap=(file,names)=>`const {${names.join(',')}} = (()=>{\n${source(file).replace(/^export /gm,'')}\nreturn {${names.join(',')}};\n})();\n`;
const worker=source('worker.js').replace(/^import .*;\n/gm,'');
mkdirSync(new URL('../dist/',import.meta.url),{recursive:true});
writeFileSync(new URL('../dist/worker.mjs',import.meta.url),wrap('page.js',['page'])+wrap('ticket-context.js',['ticketContext'])+wrap('linking.js',['linking','cleanup','connectPage','connectClient','workspaceIdentity'])+worker);
// Compile the exact scripts returned to the browser, not just their template strings.
const env={SHOPIFY_API_KEY:'check',SHOPIFY_API_SECRET:'check',SHOPIFY_API_VERSION:'2026-10',DB:{}};
new Script(await (await handle(new Request('https://check.invalid/app.js'),env)).text());
new Script(connectClient);
console.log('Built standalone Worker and verified browser-script syntax.');
