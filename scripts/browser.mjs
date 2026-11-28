import { connect } from './cdp.mjs';
const c=await connect(Number(process.env.CDP_PORT||9228));
const [action,...args]=process.argv.slice(2);
try {
  if(action==='open') {await c.send('Page.navigate',{url:args[0]});await c.until('!!window.__snowline');console.log(await c.evaluate('({title:document.title,state:window.__snowline.read().state})'));}
  if(action==='state') console.log(JSON.stringify(await c.evaluate('window.__snowline?.read()'),null,2));
  if(action==='eval') console.log(JSON.stringify(await c.evaluate(args.join(' ')),null,2));
  if(action==='click') await c.click(args[0]);
  if(action==='key') await c.key(args[0],args[1]!=='up');
  if(action==='shot') {await c.screenshot(args[0]);console.log(args[0]);}
} finally {c.close();}
