// No authenticated data or photos are cached. Failed attendance is never shown as successful.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{let data={};try{data=event.data?.json()||{}}catch{}event.waitUntil(self.registration.showNotification(data.title||'Hodoory | حضوري',{body:data.body||'',icon:'/icon-192.png?v=hodoory-brand-1',tag:data.tag||'attend',data:{path:typeof data.path==='string'&&data.path.startsWith('/')&&!data.path.startsWith('//')?data.path:'/'}}))});
self.addEventListener('notificationclick',event=>{event.notification.close();const url=new URL(event.notification.data?.path||'/',self.location.origin).href;event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>{const open=clients.find(c=>c.url===url);return open?open.focus():self.clients.openWindow(url)}))});
