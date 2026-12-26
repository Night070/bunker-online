
const socket=io();
const $=id=>document.getElementById(id);
const categories=["Профессия","Здоровье","Хобби","Багаж","Факт","Фобия"];
const defaults=[
["Врач","Профессия"],["Инженер","Профессия"],["Учитель","Профессия"],["Повар","Профессия"],["Пилот","Профессия"],["Фермер","Профессия"],["Программист","Профессия"],["Психолог","Профессия"],["Электрик","Профессия"],["Военный","Профессия"],
["Полностью здоров","Здоровье"],["Астма","Здоровье"],["Диабет","Здоровье"],["Аллергия на пенициллин","Здоровье"],["Плохое зрение","Здоровье"],["Сломана рука","Здоровье"],
["Рыбалка","Хобби"],["Садоводство","Хобби"],["Шахматы","Хобби"],["Ремонт техники","Хобби"],["Готовка","Хобби"],["Выживание в лесу","Хобби"],
["Аптечка","Багаж"],["Набор инструментов","Багаж"],["Семена овощей","Багаж"],["Фильтр для воды","Багаж"],["Радиоприёмник","Багаж"],["Фотоальбом","Багаж"],
["Знает основы первой помощи","Факт"],["Умеет водить грузовик","Факт"],["Не умеет плавать","Факт"],["Говорит на трёх языках","Факт"],["Был в экспедиции","Факт"],
["Боязнь темноты","Фобия"],["Боязнь замкнутого пространства","Фобия"],["Боязнь насекомых","Фобия"],["Боязнь высоты","Фобия"]
].map((x,i)=>({id:"d"+i,title:x[0],category:x[1],enabled:true}));
let deck=JSON.parse(localStorage.getItem("bunkerDeck")||"null")||defaults.map(x=>({...x}));
let room=null,hand=[],isHost=false,playerId=null;
function saveDeck(){localStorage.setItem("bunkerDeck",JSON.stringify(deck))}
function show(id){["home","lobby","game"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
function activeDeck(){return deck.filter(c=>c.enabled)}
function renderDeck(){
 const q=$("searchCards").value.toLowerCase(),cat=$("categoryFilter").value;
 const list=deck.filter(c=>(cat==="all"||c.category===cat)&&c.title.toLowerCase().includes(q));
 $("deckList").innerHTML=list.map(c=>`<label class="cardRow"><input type="checkbox" data-card="${c.id}" ${c.enabled?"checked":""}><span>${esc(c.title)}</span><span class="cat">${esc(c.category)}</span><button data-delete="${c.id}" title="Удалить" class="secondary" style="padding:4px 8px">×</button></label>`).join("");
 $("cardCount").textContent=activeDeck().length+" активно";
 document.querySelectorAll("[data-card]").forEach(el=>el.onchange=()=>{let c=deck.find(x=>x.id===el.dataset.card);c.enabled=el.checked;saveDeck();renderDeck();syncCards()});
 document.querySelectorAll("[data-delete]").forEach(el=>el.onclick=e=>{e.preventDefault();deck=deck.filter(x=>x.id!==el.dataset.delete);saveDeck();renderDeck();syncCards()});
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function syncCards(){if(isHost)socket.emit("room:cards",{cards:activeDeck()})}
categories.forEach(c=>{let o=document.createElement("option");o.value=c;o.textContent=c;$("categoryFilter").append(o)});
$("createBtn").onclick=()=>socket.emit("room:create",{name:$("playerName").value||"Игрок",cards:activeDeck()},res=>{if(!res.ok)return alert(res.error);room=res.room;isHost=true;playerId=socket.id;show("lobby");renderRoom();});
$("showJoin").onclick=()=>$("joinBox").classList.toggle("hidden");
$("joinBtn").onclick=()=>socket.emit("room:join",{code:$("roomCode").value,name:$("playerName").value||"Игрок"},res=>{if(!res.ok)return alert(res.error);room=res.room;isHost=false;playerId=socket.id;show("lobby");renderRoom();});
function renderRoom(){if(!room)return;$("roomTitle").textContent=room.code;$("playerCount").textContent=room.players.length+" / 12";$("players").innerHTML=room.players.map(p=>`<li>${esc(p.name)} ${p.id===room.hostId?"<span class='cat'>ВЕДУЩИЙ</span>":""}</li>`).join("");$("startGame").style.display=isHost?"":"none";$("editor").style.display=isHost?"":"none";$("copyLink").onclick=()=>navigator.clipboard.writeText(location.origin+"?room="+room.code).then(()=>$("copyLink").textContent="Ссылка скопирована");}
socket.on("room:update",r=>{if(room&&r.code===room.code){room=r;renderRoom();if(r.phase!=="lobby")renderGame()}});
socket.on("game:hand",h=>{hand=h;renderHand()});
socket.on("game:result",r=>{$("gameMessage").textContent=`Раунд ${r.round}: из бункера исключён игрок ${r.name}.`});
$("startGame").onclick=()=>socket.emit("game:start",{},res=>{if(!res.ok)alert(res.error)});
function renderHand(){$("myHand").innerHTML=hand.map(c=>`<div class="playingCard"><small>${esc(c.category)}</small><b>${esc(c.title)}</b></div>`).join("")}
function renderGame(){show("game");$("round").textContent=room.round;$("gamePlayers").innerHTML=room.players.map(p=>`<li>${esc(p.name)} <span class="cat">${p.alive?"В ИГРЕ":"ВЫБЫЛ"}</span></li>`).join("");$("voteTargets").innerHTML=room.players.filter(p=>p.alive&&p.id!==socket.id).map(p=>`<button data-vote="${p.id}">${esc(p.name)}</button>`).join("");document.querySelectorAll("[data-vote]").forEach(b=>b.onclick=()=>socket.emit("game:vote",{targetId:b.dataset.vote},r=>{if(!r.ok)alert(r.error);else $("gameMessage").textContent="Голос принят."}));if(room.phase==="finished")$("phase").textContent="ИГРА ОКОНЧЕНА";else $("phase").textContent="ОБСУЖДЕНИЕ";}
$("searchCards").oninput=renderDeck;$("categoryFilter").onchange=renderDeck;
$("addCard").onclick=()=>{let title=$("newTitle").value.trim();if(!title)return;deck.push({id:"u"+Date.now(),title,category:$("newCategory").value,enabled:true});$("newTitle").value="";saveDeck();renderDeck();syncCards()};
$("resetDeck").onclick=()=>{if(confirm("Вернуть стандартную колоду? Ваши изменения будут заменены.")){deck=defaults.map(x=>({...x}));saveDeck();renderDeck();syncCards()}};
renderDeck();
const params=new URLSearchParams(location.search);if(params.get("room")){$("roomCode").value=params.get("room");$("joinBox").classList.remove("hidden")}
