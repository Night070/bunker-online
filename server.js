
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
const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function publicRoom(room) {
  return {
    code: room.code, hostId: room.hostId, phase: room.phase,
    players: room.players.map(p => ({id:p.id, name:p.name, alive:p.alive, ready:p.ready})),
    cards: room.cards, bunker: room.bunker, round: room.round,
    votes: room.votes, eliminated: room.eliminated
  };
}
function emitRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }

io.on("connection", socket => {
  socket.on("room:create", ({name, cards}, cb) => {
    let roomCode; do { roomCode = code(); } while (rooms.has(roomCode));
    const room = {
      code: roomCode, hostId: socket.id, phase: "lobby", round: 0,
      cards: Array.isArray(cards) ? cards : [],
      bunker: {capacity: 3, disaster: "Глобальная катастрофа", description:"Связь с внешним миром потеряна."},
      players: [{id:socket.id, name:(name||"Игрок 1").slice(0,24), alive:true, ready:false, hand:[]}],
      votes: {}, eliminated: []
    };
    rooms.set(roomCode, room); socket.join(roomCode);
    cb({ok:true, code:roomCode, room:publicRoom(room), hand:[]});
    emitRoom(room);
  });

  socket.on("room:join", ({code:roomCode, name}, cb) => {
    const room = rooms.get(String(roomCode||"").toUpperCase());
    if (!room) return cb({ok:false, error:"Комната не найдена."});
    if (room.phase !== "lobby") return cb({ok:false, error:"Игра уже началась."});
    if (room.players.length >= 12) return cb({ok:false, error:"В комнате максимум 12 игроков."});
    if (room.players.some(p=>p.id===socket.id)) return cb({ok:true, room:publicRoom(room), hand:[]});
    room.players.push({id:socket.id, name:(name||"Игрок").slice(0,24), alive:true, ready:false, hand:[]});
    socket.join(room.code);
    cb({ok:true, room:publicRoom(room), hand:[]}); emitRoom(room);
  });

  socket.on("room:cards", ({cards}, cb) => {
    const room = [...rooms.values()].find(r=>r.hostId===socket.id);
    if (!room || room.phase!=="lobby") return cb?.({ok:false,error:"Недоступно."});
    room.cards = Array.isArray(cards) ? cards.slice(0,1000) : [];
    emitRoom(room); cb?.({ok:true});
  });

  socket.on("game:start", (_, cb) => {
    const room = [...rooms.values()].find(r=>r.hostId===socket.id);
    if (!room || room.phase!=="lobby") return cb?.({ok:false,error:"Нельзя начать игру."});
    if (room.players.length < 2) return cb?.({ok:false,error:"Нужно минимум 2 игрока."});
    const deck = [...room.cards];
    if (!deck.length) return cb?.({ok:false,error:"В колоде нет активных карт."});
    for (const p of room.players) {
      p.hand = [];
      const categories = [...new Set(deck.map(c=>c.category))];
      for (const cat of categories) {
        const choices = deck.filter(c=>c.category===cat);
        if (choices.length) p.hand.push({...pick(choices)});
      }
    }
    room.phase="playing"; room.round=1; room.votes={}; room.eliminated=[];
    room.players.forEach(p=>io.to(p.id).emit("game:hand",p.hand));
    emitRoom(room); cb?.({ok:true});
  });

  socket.on("game:vote", ({targetId}, cb) => {
    const room = [...rooms.values()].find(r=>r.players.some(p=>p.id===socket.id));
    if (!room || room.phase!=="playing") return cb?.({ok:false,error:"Голосование сейчас недоступно."});
    if (!room.players.find(p=>p.id===socket.id)?.alive) return cb?.({ok:false,error:"Вы выбыли."});
    if (!room.players.some(p=>p.id===targetId && p.alive)) return cb?.({ok:false,error:"Игрок не найден."});
    room.votes[socket.id]=targetId;
    const living = room.players.filter(p=>p.alive);
    if (living.every(p=>room.votes[p.id])) {
      const counts={}; Object.values(room.votes).forEach(id=>counts[id]=(counts[id]||0)+1);
      const max=Math.max(...Object.values(counts));
      const tied=Object.keys(counts).filter(id=>counts[id]===max);
      const out=room.players.find(p=>p.id===pick(tied));
      if (out) {out.alive=false; room.eliminated.push(out.id);}
      room.round++; room.votes={};
      if (room.players.filter(p=>p.alive).length<=room.bunker.capacity) room.phase="finished";
      io.to(room.code).emit("game:result",{eliminated:out?.id, name:out?.name, round:room.round-1});
    }
    emitRoom(room); cb?.({ok:true});
  });

  socket.on("game:next", (_, cb) => {
    const room=[...rooms.values()].find(r=>r.hostId===socket.id);
    if (!room || room.phase!=="playing") return cb?.({ok:false,error:"Недоступно."});
    room.round++; room.votes={}; emitRoom(room); cb?.({ok:true});
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      const idx=room.players.findIndex(p=>p.id===socket.id);
      if (idx>=0) {
        if (room.phase==="lobby") room.players.splice(idx,1);
        else room.players[idx].connected=false;
        if (room.hostId===socket.id && room.players.length) room.hostId=room.players[0].id;
        emitRoom(room);
      }
    }
  });
});

server.listen(PORT, () => console.log(`Bunker Online runs on port ${PORT}`));
