import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,realpath} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server/app.mjs';
import {createAuthService} from '../server/auth-service.mjs';

test('HTTP auth boundary enforces origin, cookies and methods',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'arviva-http-'));
  let sessionToken=null;
  const signedOut={authenticated:false,email:null,products:{'module-01':{trialUsed:false,paid:false},'module-02':{trialUsed:false,paid:false}}};
  const auth={
    getSession:async token=>{sessionToken=token;return signedOut;},
    requestCode:async()=>({message:'Sent',retryAfterSeconds:60}),
    verifyCode:async()=>({token:'a'.repeat(64),email:'qa@example.com',products:signedOut.products}),
    logout:async()=>{},
  };
  let server;
  try {
    await writeFile(path.join(root,'index.html'),'PUBLIC');
    const config={origin:'http://127.0.0.1',secureCookies:false,trustProxy:false};
    server=createApp({config,auth,mailer:{ready:true,development:true},root});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    config.origin=base;
    const post=(url,body={},headers={})=>fetch(base+url,{method:'POST',headers:{Origin:base,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
    const state=await fetch(base+'/api/session',{headers:{Cookie:'arviva_session=hello'}});
    assert.equal(state.status,200);assert.equal((await state.json()).developmentMail,true);
    assert.equal(sessionToken,'hello');assert.equal(state.headers.get('cache-control'),'no-store');
    assert.equal((await fetch(base+'/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await post('/api/auth/request-code',{email:'qa@example.com'},{'Content-Type':'text/plain'})).status,415);
    assert.equal((await fetch(base+'/api/auth/verify')).status,405);
    const verified=await post('/api/auth/verify',{email:'qa@example.com',code:'123456'});
    assert.equal(verified.status,200);assert.equal((await verified.json()).authenticated,true);
    const cookie=verified.headers.get('set-cookie');
    assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);assert.doesNotMatch(cookie,/Domain=/);
    assert.equal((await post('/api/auth/request-code',{email:'x'.repeat(5000)})).status,413);
    assert.equal(await (await fetch(base+'/runtime-config.js')).text(),"export const mode = 'live';\n");
    assert.equal(await (await fetch(base+'/')).text(),'PUBLIC');
    const out=await post('/api/auth/logout');assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
  } finally {if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}await rm(root,{recursive:true,force:true});}
});

async function productServer(t, production=true) {
  const root=await mkdtemp(path.join(os.tmpdir(),'arviva-product-'));
  const unavailable=t.mock.fn(async()=>{throw new Error('Database unavailable');});
  const auth=createAuthService({pool:{query:unavailable,connect:unavailable},secret:'test-only-secret-for-product-http',sendCode:async()=>{}});
  const config={origin:'http://127.0.0.1',secureCookies:false,trustProxy:false,production};
  const server=createApp({config,auth,mailer:{ready:false},root});
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(root,{recursive:true,force:true});
    assert.equal(unavailable.mock.callCount(),0,'Product entry must not access the database');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  config.origin=`http://127.0.0.1:${server.address().port}`;
  return {root,base:config.origin};
}

const visitors=[{}, {Cookie:'arviva_session=expired'}, {Cookie:'arviva_session='+'a'.repeat(64)}];

test('local live preview keeps Prediction on loopback without client scripts', async t=>{
  const {base}=await productServer(t,false);
  const response=await fetch(base+'/prediction-platform?next=https://example.com/',{redirect:'manual'});
  assert.equal(response.status,302);
  assert.equal(new URL(response.headers.get('location'),base).href,base+'/prediction-demo.html');
});

test('legacy product links and filesystem aliases redirect to fixed platforms without a session lookup',async t=>{
  const {base,root}=await productServer(t);
  const products=[
    ['research-platform','https://research.arvivatherap.com/'],
    ['prediction-platform','https://thesis.arvivatherap.com'],
  ];
  for(const [name,destination] of products){
    const directory=path.join(root,name);
    await mkdir(directory);
    await writeFile(path.join(directory,'index.html'),'OBSOLETE');
    await symlink(directory,path.join(root,name+'-alias'),'junction');
    const routes=[`/${name}`,`/${name}/`,`/${name}/index.html`,`/${name.replace('-','%2d')}/index.html`,
      `//${name}//index.html`,`/${name.toUpperCase()}?next=https://evil.example`,`/${name}-alias`,`/${name}-alias/index.html`];
    if(process.platform==='win32'&&name==='prediction-platform'){
      const shortFile=await realpath(path.join(root,'PREDIC~1','index.html')).catch(()=>null);
      if(shortFile===await realpath(path.join(directory,'index.html')))routes.push('/PREDIC~1/index.html');
      else t.diagnostic('NTFS short names are disabled on this filesystem; junction aliases remain covered.');
    }
    for(const route of routes){
      for(const method of ['GET','HEAD']){
        for(const headers of visitors){
          const response=await fetch(base+route,{method,redirect:'manual',headers});
          assert.equal(response.status,302,route);
          assert.equal(response.headers.get('location'),destination,route);
          assert.equal(response.headers.get('cache-control'),'no-store');
          assert.equal(response.headers.get('set-cookie'),null);
        }
      }
      assert.equal((await fetch(base+route,{method:'POST',redirect:'manual'})).status,405,route);
    }
  }
});

test('product entry accepts only same-origin JSON POSTs for known products and ignores custom destinations',async t=>{
  const {base}=await productServer(t);
  const post=(url,headers={},body='{}')=>fetch(base+url,{method:'POST',headers:{Origin:base,'Content-Type':'application/json',...headers},body,redirect:'manual'});
  assert.equal((await post('/api/products/module-03/enter')).status,404);
  for(const [id,url] of [['module-01','https://research.arvivatherap.com'],['module-02','https://thesis.arvivatherap.com']]){
    const endpoint=`/api/products/${id}/enter`;
    assert.equal((await fetch(base+endpoint)).status,405);
    assert.equal((await fetch(base+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await post(endpoint,{Origin:'https://evil.example'})).status,403);
    assert.equal((await post(endpoint,{'Sec-Fetch-Site':'cross-site'})).status,403);
    assert.equal((await post(endpoint,{'Content-Type':'text/plain'})).status,415);
    assert.equal((await post(endpoint,{},'[]')).status,400);
    assert.equal((await post(endpoint,{},JSON.stringify({data:'x'.repeat(5000)}))).status,413);
    for(const headers of visitors){
      const response=await post(endpoint,headers);
      assert.equal(response.status,200,id);
      assert.deepEqual(await response.json(),{url});
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('set-cookie'),null);
    }
    const custom=await post(endpoint+'?next=https://evil.example',{},JSON.stringify({url:'https://evil.example'}));
    assert.deepEqual(await custom.json(),{url});
  }
});
