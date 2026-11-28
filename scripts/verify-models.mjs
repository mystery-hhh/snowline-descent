import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connect } from './cdp.mjs';

const c = await connect(Number(process.env.CDP_PORT || 9437));
const base = process.env.TEST_URL || 'http://127.0.0.1:5193/';
const output = resolve(process.env.TEST_OUTPUT || 'screenshots');
const assets = resolve(process.env.MODEL_OUTPUT || 'public/models');
const report = { checks: [], models: [], errors: [] };
const exports = [];
const check = (name, condition) => { assert.ok(condition, name); report.checks.push(name); console.log('PASS', name); };
try {
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, right: 0, bottom: 0 } });
  await c.send('Page.navigate', { url: `${base}?view=models` });
  await c.until('!!window.__modelPreview', 30000);
  const initial = await c.evaluate('window.__modelPreview.stats()');
  check('preview uses real volumetric geometry', initial.meshes > 10 && initial.triangles > 10000 && initial.bounds.every(x => x > 1));
  await c.screenshot(resolve(output, 'model-rider-front.png'));
  const cameraBefore = await c.evaluate('window.__modelPreview.camera.position.toArray()');
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x: 900, y: 480 });
  for (let x = 900; x <= 1150; x += 25) await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x, y: 480 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: 1150, y: 480 });
  const cameraAfter = await c.evaluate('window.__modelPreview.camera.position.toArray()');
  check('real pointer drag rotates the camera', Math.hypot(...cameraBefore.map((v, i) => v - cameraAfter[i])) > 0.2);
  await c.click('[data-view="back"]');
  await c.screenshot(resolve(output, 'model-rider-back.png'));
  await c.click('[data-action="animate"]');
  const before = await c.evaluate('window.__modelPreview.group.getObjectByName("jacket-torso").rotation.x');
  await c.until(`Math.abs(window.__modelPreview.group.getObjectByName('jacket-torso').rotation.x-(${before}))>0.015`, 5000);
  check('sliding preview drives the actual articulated model', true);
  await c.click('[data-action="animate"]');
  const options = await c.evaluate('Array.from(document.querySelector(".model-select").options).map(o=>({value:o.value,label:o.text}))');
  for (const option of options) {
    await c.evaluate(`(()=>{const s=document.querySelector('.model-select');s.value=${JSON.stringify(option.value)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await c.until(`window.__modelPreview.stats().asset===${JSON.stringify(option.value)}`);
    await c.screenshot(resolve(output, `model-${option.value}.png`));
    const stats = await c.evaluate('window.__modelPreview.stats()');
    check(`${option.value} stays correctly framed after model switching`, stats.bounds.every(x => x > 0 && x < 3.6));
    check(`${option.value} animation control matches model capabilities`, await c.evaluate(`document.querySelector('[data-action="animate"]').disabled===${option.value !== 'rider'}`));
    const bytes = await c.evaluate(`(async()=>{const result=await window.__modelPreview.exportModel();const bytes=new Uint8Array(result);let str='';for(let i=0;i<bytes.length;i+=32768)str+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(str);})()`);
    const data = Buffer.from(bytes, 'base64');
    check(`${option.value} exports a real GLB`, data.readUInt32LE(0) === 0x46546c67 && data.length > 1000);
    const jsonLength = data.readUInt32LE(12);
    const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
    check(`${option.value} contains mesh primitives and materials`, gltf.meshes.length > 0 && gltf.materials.length > 0);
    if (option.value === 'rider') check('rider GLB contains carve, jump and flip clips', gltf.animations.length === 3);
    exports.push({ path: resolve(assets, `snowline-${option.value}.glb`), data });
    report.models.push({ ...stats, bytes: data.length, animations: gltf.animations?.map(a => a.name) ?? [] });
  }
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await c.evaluate("document.querySelector('.model-select').value='rider';document.querySelector('.model-select').dispatchEvent(new Event('change'))");
  await c.click('[data-view="front"]');
  check('mobile model controls fit the viewport', await c.evaluate("document.documentElement.scrollWidth===innerWidth && [...document.querySelectorAll('.model-tools button')].every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})"));
  await c.screenshot(resolve(output, 'model-rider-mobile.png'));
  report.errors = c.events.filter(e => e.method === 'Runtime.exceptionThrown' || e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error');
  check('model studio has no browser errors', report.errors.length === 0);
  for (const artifact of exports) await writeFile(artifact.path, artifact.data);
  report.passed = true;
} catch (error) {
  report.passed = false; report.error = String(error.stack || error); console.error(error); process.exitCode = 1;
} finally {
  await writeFile(resolve(output, 'model-verification.json'), JSON.stringify(report, null, 2));
  c.close();
}
