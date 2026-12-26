const socket=io();
const $=id=>document.getElementById(id);
let myId=null, roomCode=null, isHost=false, roomState=null, myHand=[];
const landing=$("landing"), room=$("room");
function toast(t){const el=$("toast");el.textContent=t;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function name(){return $("nameInput").value.trim()}
function joinRoom(code){socket.emit("room:join",{code,name:name()})}
$("createBtn").onclick=()=>{if(!name())return toast("Сначала введи своё имя.");socket.emit("room:create",{name:name()})};
$("joinBtn").onclick=()=>joinRoom($("codeInput").value);
$("codeInput").addEventListener("keydown",e=>{if(e.key==="Enter")joinRoom($("codeInput").value)});
socket.on("connect",()=>{myId=socket.id;const code=new URLSearchParams(location.search).get("room");if(code){$("codeInput").value=code;toast("Введи имя, чтобы войти в комнату.");}});
socket.on("room:joined",({code,host})=>{roomCode=code;isHost=host;history.replaceState(null,"",`?room=${code}`);landing.classList.add("hidden");room.classList.remove("hidden");$("roomCodeLabel").textContent=code;$("hostPanel").classList.toggle("hidden",!host);$("startGame").classList.toggle("hidden",!host);$("resetGame").classList.toggle("hidden",!host);if(host)socket.emit("cards:get");toast(host?"Убежище создано. Приглашай друзей!":"Ты в убежище.");});
socket.on("room:update",r=>{roomState=r;renderRoom(r)});
socket.on("error:message",toast);
$("copyLink").onclick=async()=>{const url=location.origin+`/?room=${roomCode}`;try{await navigator.clipboard.writeText(url);toast("Ссылка скопирована! Отправь её друзьям.");}catch{prompt("Скопируй ссылку:",url)}};
function renderRoom(r){
 $("playerCount").textContent=`${r.players.length} / 12`;$("players").innerHTML="";
 r.players.forEach((p,i)=>{const d=document.createElement("div");d.className="player"+(!p.alive?" dead":"");d.innerHTML=`<div class="avatar">${escapeHtml(p.name.slice(0,1).toUpperCase())}</div><strong>${escapeHtml(p.name)}</strong><small>${p.host?"ВЕДУЩИЙ":p.alive?"В УБЕЖИЩЕ":"ИСКЛЮЧЁН"}</small>`;$("players").append(d)});
 $("phaseLabel").textContent=r.phase==="lobby"?"ЛОББИ":r.phase==="voting"?"ГОЛОСОВАНИЕ":`РАУНД ${r.round}`;
 $("lobbyMessage").classList.toggle("hidden",r.phase!=="lobby");$("handArea").classList.toggle("hidden",r.phase==="lobby");
 $("startGame").classList.toggle("hidden",!isHost||r.phase!=="lobby");
 $("targetSelect").innerHTML=r.players.filter(p=>p.alive&&p.id!==myId).map(p=>`<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
 $("startVote").classList.toggle("hidden",!isHost||r.phase!=="playing");
 $("voteArea").classList.toggle("hidden",r.phase!=="voting");
 $("finishVote").classList.toggle("hidden",!isHost||r.phase!=="voting");
 $("voteText").textContent=r.vote?`Кандидат на исключение: ${r.players.find(p=>p.id===r.vote.targetId)?.name||"игрок"}.`:"";
 if(r.vote){const yes=r.vote.counts?.yes||0,no=r.vote.counts?.no||0;$("voteTally").textContent=`Голосов за: ${yes} · против: ${no}`;}
 if(isHost&&r.phase==="lobby")socket.emit("cards:get");
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
socket.on("cards:list",cards=>{const active=cards.filter(c=>c.enabled).length;$("deckCount").textContent=`${active} АКТИВНЫХ / ${cards.length} ВСЕГО`;$("deckList").innerHTML="";cards.forEach(c=>{const d=document.createElement("label");d.className="deck-item";d.innerHTML=`<input type="checkbox" ${c.enabled?"checked":""}><span title="${escapeHtml(c.category)}: ${escapeHtml(c.text)}"><b>${escapeHtml(c.category)}:</b> ${escapeHtml(c.text)}${c.custom?" · СВОЯ":""}</span>${c.custom?'<button title="Удалить">×</button>':""}`;d.querySelector("input").onchange=e=>socket.emit("cards:toggle",{id:c.id,enabled:e.target.checked});const del=d.querySelector("button");if(del)del.onclick=()=>socket.emit("cards:delete",{id:c.id});$("deckList").append(d)});});
$("addCard").onclick=()=>{socket.emit("cards:add",{category:$("newCategory").value,text:$("newCard").value});$("newCard").value=""};
$("saveSettings").onclick=()=>{socket.emit("settings:update",{cardsPerPlayer:$("cardsPerPlayer").value});toast("Настройки сохранены.")};
$("startGame").onclick=()=>socket.emit("game:start");
socket.on("game:hand",({cards,round})=>{myHand=cards;renderHand()});
function renderHand(){$("hand").innerHTML="";myHand.forEach(c=>{const b=document.createElement("button");b.className="card"+(c.revealed?" opened":"");b.innerHTML=`<b>${c.revealed?escapeHtml(c.category):"ЗАПЕЧАТАНО"}</b><span>${c.revealed?escapeHtml(c.text):"Нажми, чтобы раскрыть"}</span>`;b.onclick=()=>{if(!c.revealed)socket.emit("card:reveal",{id:c.id})};$("hand").append(b)})}
socket.on("card:revealed",d=>{const m=document.createElement("div");m.className="message system";m.textContent=`${d.playerName} открыл карту «${d.card.category}: ${d.card.text}»`;$("chatMessages").append(m);$("chatMessages").scrollTop=$("chatMessages").scrollHeight});
$("startVote").onclick=()=>{const targetId=$("targetSelect").value;if(!targetId)return toast("Некого выбирать.");socket.emit("vote:start",{targetId})};
$("voteYes").onclick=()=>socket.emit("vote:cast",{choice:"yes"});
$("voteNo").onclick=()=>socket.emit("vote:cast",{choice:"no"});
$("finishVote").onclick=()=>socket.emit("vote:finish");
$("resetGame").onclick=()=>{if(confirm("Вернуть комнату в лобби?"))socket.emit("game:reset")};
$("chatForm").onsubmit=e=>{e.preventDefault();const text=$("chatInput").value.trim();if(text){socket.emit("chat:send",{text});$("chatInput").value=""}};
socket.on("chat:message",m=>{const d=document.createElement("div");d.className="message"+(m.system?" system":m.name===name()?" mine":"");if(m.system)d.textContent=m.text;else d.innerHTML=`<strong>${escapeHtml(m.name)}</strong><p>${escapeHtml(m.text)}</p><time>${new Date(m.at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</time>`;$("chatMessages").append(d);$("chatMessages").scrollTop=$("chatMessages").scrollHeight});
