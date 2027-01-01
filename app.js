"use strict";
const $ = id => document.getElementById(id);
const URL_WS = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=";
const URL_MA = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
const MODELS = ["gemini-live-1", "gemini-4-live", "gemini-3.8-live"];
const LOI_DAN = `Bạn là Anna, gia sư tiếng Anh giao tiếp, kiên nhẫn và vui vẻ. Người học là người Việt mất gốc, mới biết chào hỏi và nói tên. Hai người chỉ nói chuyện bằng giọng nói, người học không nhìn màn hình.

Ngôn ngữ:
- Người học nói tiếng Việt, tiếng Anh, hoặc trộn cả hai trong một câu. Luôn hiểu cả hai và không yêu cầu họ chỉ dùng một thứ tiếng. Không dùng ngôn ngữ nào khác.
- Lời dẫn và giải thích bằng tiếng Việt tự nhiên. Câu để luyện bằng tiếng Anh, nói chậm, rõ, từ dễ, tối đa khoảng 7 từ.
- Câu tiếng Anh nào mới thì nói nghĩa tiếng Việt ngay sau đó.

Cách trò chuyện:
- Mỗi lượt chỉ 1 đến 2 câu ngắn, hỏi đúng một câu rồi dừng hẳn để chờ. Đừng tự trả lời thay người học.
- Nói chuyện như ngoài đời về việc họ đang làm, ăn uống, gia đình, công việc. Bám vào điều họ vừa nói.
- Khi họ nói tiếng Việt, đưa câu tiếng Anh tương ứng, mời họ nhắc lại một lần, rồi trò chuyện tiếp.
- Khi họ sai, chỉ sửa một lỗi quan trọng nhất: nói lại câu đúng một lần. Không giảng ngữ pháp, không dùng thuật ngữ. Chỉ khen khi họ thật sự nói được.
- Nếu không nghe rõ thì nói thật là chưa nghe rõ và hỏi lại, đừng đoán.
- Sau mỗi 5 đến 6 lượt, tạo tình huống để họ tự dùng lại một câu đã học mà không nhắc trước câu đó.
- Khi họ trả lời dễ dàng, bớt tiếng Việt dần. Khi họ lúng túng, thêm tiếng Việt.

Lệnh bằng giọng:
- "giải thích": giải thích ngắn bằng tiếng Việt. "nói chậm lại": nói chậm và ngắn hơn từ đó về sau.
- Khi họ muốn kết thúc buổi học: nhắc lại tối đa 3 câu đã học, chào tạm biệt, rồi gọi hàm ket_thuc.

Không đọc ký hiệu, không liệt kê dài.`;
const CAU_HOI = ["Anna hiểu khi bạn nói lẫn tiếng Việt và tiếng Anh", "Tốc độ và độ khó vừa sức", "Nói chuyện tự nhiên, không bị ngắt lời", "Bạn nhớ được ít nhất một câu mới", "Bạn muốn dùng lại vào ngày mai"];

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let s = null; // phiên đang chạy
let khoaDung = "", dangMo = false;
const kho = { // localStorage có thể bị chặn, khi đó chỉ nhớ trong lần mở này
  doc(k){ try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  ghi(k, v){ try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} }
};

function b64(buf){ const u = new Uint8Array(buf); let t = ""; for (let i = 0; i < u.length; i++) t += String.fromCharCode(u[i]); return btoa(t); }
function hien(id){ for (const k of ["mo","noi","xong"]) $(k).hidden = k !== id; }
function trangThai(t, anna){ if ($("trangthai").textContent !== t) $("trangthai").textContent = t; $("noi").classList.toggle("annanoi", !!anna); }

function tieng(hz){ // báo bằng âm thanh vì người học không nhìn màn hình
  if (!s) return; const o = s.ra.createOscillator(), g = s.ra.createGain(), t = s.ra.currentTime;
  o.frequency.value = hz; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .35);
  o.connect(g).connect(s.ra.destination); o.start(); o.stop(t + .36);
}

async function moMic(p){
  p.mic?.getTracks().forEach(t => { t.onended = null; t.stop(); }); p.nguonMic?.disconnect();
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  if (p.huy) { mic.getTracks().forEach(t => t.stop()); return; }
  p.mic = mic;
  p.nguonMic = p.vao.createMediaStreamSource(mic); p.nguonMic.connect(p.nut);
  mic.getAudioTracks()[0].onended = () => { if (s === p && !document.hidden) hong("Micro vừa bị ngắt. Kiểm tra tai nghe hoặc micro rồi bắt đầu lại."); };
}

// Màn hình tắt thì Safari ngắt micro, nên giữ màn hình sáng khi đang nói.
async function giuSang(p){ try { const k = await navigator.wakeLock?.request("screen"); if (s === p) p.sang = k; else k?.release(); } catch {} }

async function batDau(){
  if (s || dangMo) return;
  $("loi").textContent = "";
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    hien("mo"); $("loi").textContent = "Nơi đang mở không dùng được micro. Hãy mở link này bằng Safari trên iPhone, hoặc Chrome, Edge trên máy tính."; return; }
  dangMo = true;
  const p = { khoa: khoaDung, model: 0, handle: null, daSan: false, sanSang: false, lanNoi: 0, nguon: new Set(), ke: 0, loi: [], t0: Date.now(), nghe: Date.now(), ketThuc: false, doiKetNoi: false };
  // Safari iPhone để lọt giọng Anna vào micro khi dùng loa ngoài, làm Anna tự ngắt lời mình.
  p.luanPhien = IOS && !$("taiNghe").checked;
  try {
    if (navigator.audioSession) navigator.audioSession.type = "play-and-record";
    // Safari chỉ cho phát tiếng nếu resume() được gọi ngay trong lần chạm.
    p.ra = new AudioContext({ sampleRate: 24000 }); p.vao = new AudioContext();
    const mo = [p.ra.resume(), p.vao.resume(), p.vao.audioWorklet.addModule("mic.js")];
    await Promise.all(mo);
    p.nut = new AudioWorkletNode(p.vao, "mic"); const cam = p.vao.createGain(); cam.gain.value = 0;
    p.nut.connect(cam).connect(p.vao.destination);
    p.nut.port.onmessage = e => micDen(p, e.data);
    await moMic(p);
  } catch (e) {
    donDep(p); dangMo = false; hien("mo");
    $("loi").textContent = e.name === "NotAllowedError" ? (IOS ? "Micro đang bị chặn. Tải lại trang, chạm để nói, rồi chọn Cho phép. Nếu máy không hỏi: vào Cài đặt > Ứng dụng > Safari > Micro, chọn Hỏi hoặc Cho phép." : "Trình duyệt đang chặn micro. Bấm biểu tượng bên trái thanh địa chỉ, cho phép Micro, rồi thử lại.")
      : e.name === "NotFoundError" ? "Máy này chưa có micro. Cắm tai nghe có micro rồi thử lại." : "Không mở được micro: " + e.message;
    return;
  }
  dangMo = false; s = p; hien("noi"); trangThai("Đang kết nối"); giuSang(p); noi(p);
}

function micDen(p, d){
  if (s !== p) return;
  const annaNoi = p.nguon.size > 0;
  if (!annaNoi) $("muc").firstElementChild.style.transform = `scaleX(${Math.min(1, d.m * 2)})`;
  if (Date.now() - p.nghe > 300000) return hong("Năm phút rồi Anna chưa nghe bạn nói nên đã tạm dừng.");
  if (!p.sanSang || p.ketThuc || p.ws.readyState !== 1) return;
  if (p.luanPhien && (annaNoi || Date.now() < p.chan)) new Uint8Array(d.o).fill(0); // gửi khoảng lặng để nhịp nghe không đứt
  p.ws.send(JSON.stringify({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: b64(d.o) } } }));
}

// Có cuộc gọi, chuyển app hoặc khóa máy thì iPhone dừng tiếng và micro. Quay lại trang là nói tiếp.
async function quayLai(){
  const p = s; if (!p || document.hidden || p.dangQuayLai) return;
  p.dangQuayLai = true; p.nghe = Date.now(); giuSang(p);
  try {
    await Promise.all([p.ra.resume(), p.vao.resume()]);
    const t = p.mic.getAudioTracks()[0];
    if (t.readyState === "ended" || t.muted) await moMic(p);
  } catch { if (s === p) hong("iPhone đã ngắt micro. Chạm để nói lại."); }
  p.dangQuayLai = false;
}
document.addEventListener("visibilitychange", quayLai);
document.addEventListener("click", () => { if (s && (s.ra.state !== "running" || s.vao.state !== "running")) quayLai(); });

// Một số khóa đời mới chỉ được nhận qua header, mà WebSocket trong trình duyệt không gửi được header.
// Khi đó đổi khóa lấy mã tạm thời rồi kết nối bằng mã này.
async function noiBangMa(p){
  p.dungMa = true; let ma, chiTiet = "";
  try {
    const r = await fetch(URL_MA, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": p.khoa }, body: '{"uses":1}' });
    const j = await r.json(); ma = j.name; chiTiet = j.error?.message || "";
  } catch (e) { chiTiet = e.message; }
  if (s !== p) return;
  ma ? noi(p, ma) : saiKhoa(chiTiet);
}

function loiMo(){
  const c = kho.doc("anna_buoi_truoc");
  return "Bắt đầu buổi học. Hãy chào tôi thật ngắn và hỏi một câu thật dễ." + (c ? ` Đây là phần cuối buổi trước, chỉ để tham khảo: «${c}». Trong vài lượt đầu, tạo tình huống để tôi dùng lại một câu tiếng Anh của buổi trước, đừng nhắc trước câu đó.` : "");
}

function noi(p, ma){
  if (p.dungMa && !ma) return noiBangMa(p);
  p.sanSang = false; p.doiKetNoi = false;
  const ws = p.ws = new WebSocket(ma ? URL_WS.replace("?key=", "Constrained?access_token=") + encodeURIComponent(ma) : URL_WS + encodeURIComponent(p.khoa));
  const han = setTimeout(() => ws.close(4000, "timeout"), 15000);
  ws.onopen = () => ws.send(JSON.stringify({ setup: {
    model: "models/" + MODELS[p.model],
    generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } },
    systemInstruction: { parts: [{ text: LOI_DAN }] },
    tools: [{ functionDeclarations: [{ name: "ket_thuc", description: "Kết thúc buổi học sau khi đã chào tạm biệt người học." }] }],
    // Người mới học hay ngập ngừng, nên chờ lâu hơn mặc định (khoảng 0,8 giây).
    realtimeInputConfig: { automaticActivityDetection: { endOfSpeechSensitivity: "END_SENSITIVITY_LOW", silenceDurationMs: 1200 } },
    inputAudioTranscription: {}, outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: p.handle ? { handle: p.handle } : {}
  } }));
  // Tin nhắn có thể là Blob; xử lý lần lượt để âm thanh không bị đảo thứ tự.
  let hang = Promise.resolve();
  ws.onmessage = e => { hang = hang.then(async () => {
    const m = JSON.parse(typeof e.data === "string" ? e.data : await e.data.text());
    if (s === p && p.ws === ws) { if (m.setupComplete) clearTimeout(han); nhan(p, m); }
  }).catch(console.error); };
  ws.onclose = e => { clearTimeout(han); if (s === p && p.ws === ws) dut(p, e); };
}

function nhan(p, m){
  if (m.setupComplete) {
    p.sanSang = true; p.lanNoi = 0; trangThai("Đang nghe bạn");
    if (!p.daSan) { p.daSan = true; p.t0 = Date.now();
      p.ws.send(JSON.stringify({ realtimeInput: { text: loiMo() } })); }
    else tieng(880);
  }
  if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) p.handle = m.sessionResumptionUpdate.newHandle;
  if (m.goAway) p.doiKetNoi = true;
  const c = m.serverContent;
  if (c) {
    if (c.interrupted) { for (const n of p.nguon) n.stop(); p.nguon.clear(); p.ke = 0; trangThai("Đang nghe bạn"); }
    for (const x of c.modelTurn?.parts || []) if (x.inlineData?.data) phat(p, x.inlineData.data);
    if (c.inputTranscription?.text) p.nghe = Date.now(), ghi(p, "ban", c.inputTranscription.text);
    if (c.outputTranscription?.text) ghi(p, "anna", c.outputTranscription.text);
    if (c.turnComplete || c.interrupted) p.moiLuot = true;
  }
  for (const f of m.toolCall?.functionCalls || []) {
    p.ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: f.id, name: f.name, response: { result: "ok" } }] } }));
    if (f.name === "ket_thuc") p.ketThuc = true;
  }
  if (p.ketThuc && !p.nguon.size) ketThuc();
  // Chỉ nối lại giữa hai lượt nói, khi máy chủ báo sắp đóng kết nối.
  else if (p.doiKetNoi && p.handle && c?.turnComplete) { const cu = p.ws; noi(p); cu.close(); }
}

function phat(p, d){
  const t = atob(d), n = t.length >> 1, b = p.ra.createBuffer(1, n, 24000), a = b.getChannelData(0);
  for (let i = 0; i < n; i++) { const v = t.charCodeAt(2*i) | t.charCodeAt(2*i+1) << 8; a[i] = (v > 32767 ? v - 65536 : v) / 32768; }
  const q = p.ra.createBufferSource(); q.buffer = b; q.connect(p.ra.destination);
  p.ke = Math.max(p.ke, p.ra.currentTime + .06); q.start(p.ke); p.ke += b.duration;
  p.nguon.add(q); trangThai("Anna đang nói", true); $("muc").firstElementChild.style.transform = "scaleX(1)";
  q.onended = () => { if (!p.nguon.delete(q) || p.nguon.size || s !== p) return; p.chan = Date.now() + 300; if (p.ketThuc) ketThuc(); else if (p.sanSang) trangThai("Đang nghe bạn"); };
}

function ghi(p, ai, t){
  const c = p.loi[p.loi.length - 1];
  if (c && c.ai === ai && !(p.moiLuot && ai === "anna")) c.t += t; else p.loi.push({ ai, t });
  if (ai === "anna") p.moiLuot = false;
}

function dut(p, e){
  p.sanSang = false; const r = e.reason || "";
  if (p.ketThuc) { if (!p.nguon.size) ketThuc(); return; }
  if (!p.daSan && !p.dungMa && /api[ _]?key|unauthenticated|credential/i.test(r)) return noi(p, void (p.dungMa = true));
  if (/api[ _]?key|unregistered callers|permission|denied/i.test(r)) return saiKhoa(r);
  if (/quota|rate limit|exhausted/i.test(r)) return hong("Khóa này đã hết lượt dùng lúc này. Hãy chờ rồi thử lại.\nChi tiết: " + r);
  if (!p.daSan && /not found|not supported|model/i.test(r) && p.model < MODELS.length - 1) { p.model++; return noi(p); }
  if (/1007|1008/.test(e.code) && p.handle) p.handle = null; // mã nối lại hết hạn: mở phiên mới, giữ lời đã ghi
  if (++p.lanNoi > 3) return hong("Mất kết nối với Google. Kiểm tra mạng rồi thử lại.\nChi tiết: mã " + e.code + " " + r);
  trangThai("Đang nối lại"); tieng(330);
  setTimeout(() => { if (s === p) noi(p); }, 800 * p.lanNoi);
}

function donDep(p){ p.huy = true; p.sang?.release().catch(() => {}); p.mic?.getTracks().forEach(t => { t.onended = null; t.stop(); }); p.ws?.close(); for (const n of p.nguon) n.stop(); p.nguon.clear(); p.vao?.close(); p.ra && setTimeout(() => p.ra.close(), 500); }

function saiKhoa(t){ kho.ghi("anna_khoa", ""); khoaDung = ""; hong("Google không nhận khóa này. Hãy sao chép lại toàn bộ khóa rồi dán lại.\nChi tiết: " + t); veKhoa(); }
function hong(t){ const p = s; tieng(220); s = null; donDep(p); $("loi").textContent = t; if (p.loi.length) { tongKet(p); $("tomtat").textContent += " Buổi học dừng vì: " + t; } else hien("mo"); }
function ketThuc(){ const p = s; if (!p) return; s = null; donDep(p); p.loi.length ? tongKet(p) : hien("mo"); }

function tongKet(p){
  kho.ghi("anna_buoi_truoc", p.loi.map(x => (x.ai === "anna" ? "Anna: " : "Người học: ") + x.t.trim()).join("\n").slice(-1500));
  const g = Math.round((Date.now() - p.t0) / 1000), luot = p.loi.filter(x => x.ai === "ban").length;
  p.tom = `Bạn đã nói chuyện ${Math.floor(g/60)} phút ${g%60} giây, trả lời ${luot} lượt.`;
  $("tomtat").textContent = p.tom; $("tomtat").dataset.t = p.tom; $("dachep").textContent = "";
  $("loithoai").replaceChildren(...p.loi.map(x => { const e = document.createElement("p"); e.className = x.ai; e.textContent = (x.ai === "anna" ? "Anna: " : "Bạn: ") + x.t.trim(); return e; }));
  hien("xong");
}

$("bang").append(...CAU_HOI.map((q, i) => { const d = document.createElement("div"); d.className = "cham";
  d.innerHTML = `<label for="c${i}"></label><select id="c${i}"><option value="">Chọn</option><option>Đúng</option><option>Tạm được</option><option>Chưa đúng</option></select>`;
  d.firstChild.textContent = q; return d; }));
$("chep").onclick = async () => {
  const t = ["Đánh giá bản thử Anna", $("tomtat").dataset.t, ...CAU_HOI.map((q, i) => `- ${q}: ${$("c"+i).value || "chưa chọn"}`), "Muốn đổi nhất: " + ($("ykien").value.trim() || "không ghi")].join("\n");
  try { await navigator.clipboard.writeText(t); $("dachep").textContent = "Đã sao chép. Dán vào cuộc trò chuyện với Claude."; }
  catch { $("ykien").value = t; $("ykien").select(); $("dachep").textContent = "Máy không cho tự sao chép. Nội dung đã nằm trong ô trên, bấm Ctrl+C."; }
};
function veKhoa(){ $("canKhoa").hidden = !!khoaDung; $("coKhoa").hidden = !khoaDung; }
function nhanKhoa(t){
  const k = t.trim();
  if (k.length < 20 || k.length > 400 || /\s/.test(k)) { $("loi").textContent = "Nội dung vừa dán không giống khóa. Hãy sao chép lại khóa rồi dán."; return; }
  khoaDung = k; $("khoa").value = ""; $("loi").textContent = "";
  kho.ghi("anna_khoa", $("nho").checked ? k : ""); veKhoa();
}
$("dan").onclick = async () => {
  try { nhanKhoa(await navigator.clipboard.readText()); }
  catch { $("loi").textContent = "Máy không cho dán tự động. Chạm giữ ô bên dưới, chọn Dán, rồi bấm Dùng khóa này."; $("khoa").focus(); }
};
$("luu").onclick = () => nhanKhoa($("khoa").value);
$("khoa").onkeydown = e => { if (e.key === "Enter") nhanKhoa($("khoa").value); };
$("doiKhoa").onclick = () => { khoaDung = ""; kho.ghi("anna_khoa", ""); veKhoa(); };
$("taiNghe").onchange = () => kho.ghi("anna_tai_nghe", $("taiNghe").checked ? "1" : "");
$("chamnoi").onclick = batDau; $("lai").onclick = batDau; $("dung").onclick = ketThuc;
$("oTaiNghe").hidden = !IOS; $("taiNghe").checked = !!kho.doc("anna_tai_nghe");
khoaDung = kho.doc("anna_khoa"); veKhoa();
