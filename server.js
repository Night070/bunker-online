const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const MAX_PLAYERS = 12;

const defaultCards = [
  ["Профессия","Врач-хирург"],["Профессия","Инженер-энергетик"],["Профессия","Повар"],["Профессия","Учитель биологии"],["Профессия","Военный связист"],["Профессия","Фермер"],["Профессия","Психолог"],["Профессия","Механик"],["Профессия","Ветеринар"],["Профессия","Спасатель"],
  ["Здоровье","Полностью здоров"],["Здоровье","Аллергия на пыльцу"],["Здоровье","Плохое зрение"],["Здоровье","Хроническая астма"],["Здоровье","Сильная близорукость"],["Здоровье","Здоровье нестабильное"],
  ["Хобби","Охота и рыбалка"],["Хобби","Радиолюбительство"],["Хобби","Садоводство"],["Хобби","Кулинария"],["Хобби","Первая помощь"],["Хобби","Ремонт техники"],
  ["Багаж","Аптечка на 30 дней"],["Багаж","Набор инструментов"],["Багаж","Семена овощей"],["Багаж","Рация с запасной батареей"],["Багаж","Фильтр для воды"],["Багаж","Книга по выживанию"],
  ["Факт","Знает три языка"],["Факт","Провёл год в экспедиции"],["Факт","Боится замкнутых пространств"],["Факт","Умеет водить грузовик"],["Факт","Бывший волонтёр"],
  ["Фобия","Боязнь темноты"],["Фобия","Боязнь высоты"],["Фобия","Боязнь крови"],["Фобия","Нет выраженной фобии"],
  ["Особенность","Отличная память"],["Особенность","Лидерские качества"],["Особенность","Не умеет плавать"],["Особенность","Очень вынослив"]
].map((x,i)=>({id:"base_"+i,category:x[0],text:x[1],enabled:true,custom:false}));

function code(){ return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function publicRoom(r){
  return {code:r.code,hostId:r.hostId,players:r.players.map(p=>({id:p.id,name:p.name,host:p.id===r.hostId,alive:p.alive})),
    phase:r.phase,round:r.round,settings:r.settings,cardsCount:r.cards.filter(c=>c.enabled).length,
    vote:r.vote ? {active:true,targetId:r.vote.targetId,counts:Object.fromEntries([...r.vote.votes.values()].reduce((m,v)=>{m.set(v,(m.get(v)||0)+1);return m;},new Map()))} : null};
}
function emitRoom(r){ io.to(r.code).emit("room:update",publicRoom(r)); }
function sendPrivateHand(socket,r,p){
  socket.emit("game:hand",{cards:p.hand||[],round:r.round});
}
function getPlayer(r,id){return r.players.find(p=>p.id===id);}
function isHost(r,id){return r.hostId===id;}

io.on("connection", socket=>{
  socket.on("room:create",({name,settings}={})=>{
    name=String(name||"").trim().slice(0,24);
    if(!name) return socket.emit("error:message","Введи своё имя.");
    let c=code(); while(rooms.has(c)) c=code();
    const r={code:c,hostId:socket.id,players:[{id:socket.id,name,alive:true,hand:[]}],cards:defaultCards.map(x=>({...x})),
      phase:"lobby",round:0,vote:null,chat:[],settings:{cardsPerPlayer:5,allowCustomCards:true,showVotes:true,...(settings||{})}};
    rooms.set(c,r); socket.join(c);
    socket.emit("room:joined",{code:c,host:true}); emitRoom(r);
  });

  socket.on("room:join",({code,name}={})=>{
    const c=String(code||"").trim().toUpperCase(), r=rooms.get(c);
    name=String(name||"").trim().slice(0,24);
    if(!r) return socket.emit("error:message","Комната не найдена. Проверь код или ссылку.");
    if(!name) return socket.emit("error:message","Введи своё имя.");
    if(r.players.length>=MAX_PLAYERS) return socket.emit("error:message","В комнате уже 12 игроков.");
    if(r.phase!=="lobby") return socket.emit("error:message","Игра уже началась.");
    if(r.players.some(p=>p.name.toLowerCase()===name.toLowerCase())) return socket.emit("error:message","Это имя уже занято.");
    r.players.push({id:socket.id,name,alive:true,hand:[]}); socket.join(c);
    socket.emit("room:joined",{code:c,host:false}); emitRoom(r);
    io.to(c).emit("chat:message",{name:"Система",text:`${name} присоединился к убежищу.`,system:true,at:Date.now()});
  });

  socket.on("chat:send",({text}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r)return;
    const p=getPlayer(r,socket.id), msg=String(text||"").trim().slice(0,500); if(!msg)return;
    const item={name:p.name,text:msg,at:Date.now()}; r.chat.push(item); if(r.chat.length>100)r.chat.shift();
    io.to(r.code).emit("chat:message",item);
  });

  socket.on("cards:get",()=>{const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(r&&isHost(r,socket.id))socket.emit("cards:list",r.cards);});
  socket.on("cards:toggle",({id,enabled}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="lobby")return;
    const c=r.cards.find(x=>x.id===id); if(c)c.enabled=!!enabled; emitRoom(r); socket.emit("cards:list",r.cards);
  });
  socket.on("cards:add",({category,text}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="lobby")return;
    category=String(category||"Своя карта").trim().slice(0,32); text=String(text||"").trim().slice(0,100);
    if(!text)return socket.emit("error:message","Напиши текст карты.");
    r.cards.push({id:"custom_"+crypto.randomBytes(6).toString("hex"),category,text,enabled:true,custom:true});
    socket.emit("cards:list",r.cards); emitRoom(r);
  });
  socket.on("cards:delete",({id}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="lobby")return;
    r.cards=r.cards.filter(x=>x.id!==id); socket.emit("cards:list",r.cards); emitRoom(r);
  });
  socket.on("settings:update",settings=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="lobby")return;
    const n=Number(settings.cardsPerPlayer); r.settings.cardsPerPlayer=Math.max(3,Math.min(8,Number.isFinite(n)?n:5)); emitRoom(r);
  });

  socket.on("game:start",()=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="lobby")return;
    const pool=r.cards.filter(c=>c.enabled); const count=r.settings.cardsPerPlayer;
    if(pool.length<count*r.players.length)return socket.emit("error:message",`Недостаточно активных карт. Нужно минимум ${count*r.players.length}.`);
    const shuffled=pool.sort(()=>Math.random()-.5);
    r.players.forEach((p,i)=>{p.hand=shuffled.slice(i*count,(i+1)*count).map(c=>({...c,revealed:false}));});
    r.phase="playing";r.round=1;r.vote=null;emitRoom(r);
    r.players.forEach(p=>{const s=io.sockets.sockets.get(p.id);if(s)sendPrivateHand(s,r,p);});
    io.to(r.code).emit("chat:message",{name:"Система",text:"Игра началась. Открывайте карты по одной и обсуждайте кандидатов.",system:true,at:Date.now()});
  });

  socket.on("card:reveal",({id}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||r.phase!=="playing")return;
    const p=getPlayer(r,socket.id), c=p.hand.find(x=>x.id===id); if(!c||c.revealed)return;
    c.revealed=true; io.to(r.code).emit("card:revealed",{playerId:p.id,playerName:p.name,card:{category:c.category,text:c.text}});
    sendPrivateHand(socket,r,p);
  });

  socket.on("vote:start",({targetId}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="playing")return;
    if(!getPlayer(r,targetId)||!getPlayer(r,targetId).alive)return;
    r.vote={targetId,votes:new Map()};r.phase="voting";emitRoom(r);
    io.to(r.code).emit("chat:message",{name:"Система",text:"Началось голосование. Каждый живой игрок может отдать один голос за исключение выбранного участника.",system:true,at:Date.now()});
  });
  socket.on("vote:cast",({choice}={})=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||r.phase!=="voting"||!r.vote)return;
    const p=getPlayer(r,socket.id); if(!p||!p.alive||r.vote.votes.has(socket.id))return;
    if(choice!=="yes"&&choice!=="no")return;
    r.vote.votes.set(socket.id,choice); emitRoom(r);
  });
  socket.on("vote:finish",()=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id)||r.phase!=="voting"||!r.vote)return;
    const yes=[...r.vote.votes.values()].filter(v=>v==="yes").length;
    const no=[...r.vote.votes.values()].filter(v=>v==="no").length;
    const target=getPlayer(r,r.vote.targetId);
    if(target&&yes>no){target.alive=false;io.to(r.code).emit("chat:message",{name:"Система",text:`${target.name} покидает убежище по итогам голосования (${yes} за, ${no} против).`,system:true,at:Date.now()});}
    else io.to(r.code).emit("chat:message",{name:"Система",text:`Голосование завершено: участник остаётся (${yes} за, ${no} против).`,system:true,at:Date.now()});
    r.vote=null;r.phase="playing";r.round++;emitRoom(r);
  });
  socket.on("game:reset",()=>{
    const r=[...rooms.values()].find(x=>x.players.some(p=>p.id===socket.id)); if(!r||!isHost(r,socket.id))return;
    r.phase="lobby";r.round=0;r.vote=null;r.players.forEach(p=>{p.alive=true;p.hand=[];});
    emitRoom(r);io.to(r.code).emit("chat:message",{name:"Система",text:"Ведущий вернул комнату в лобби.",system:true,at:Date.now()});
  });

  socket.on("disconnect",()=>{
    for(const [code,r] of rooms){
      const idx=r.players.findIndex(p=>p.id===socket.id);if(idx<0)continue;
      const [left]=r.players.splice(idx,1);
      if(!r.players.length){rooms.delete(code);continue;}
      if(r.hostId===socket.id)r.hostId=r.players[0].id;
      if(r.vote)r.vote.votes.delete(socket.id);
      io.to(code).emit("chat:message",{name:"Система",text:`${left.name} отключился.`,system:true,at:Date.now()});
      emitRoom(r);
    }
  });
});

server.listen(PORT,()=>console.log(`Bunker server listening on ${PORT}`));
