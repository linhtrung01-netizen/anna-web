"use strict";
// Trao khóa và tiến độ thẳng cho cửa sổ trang mới. Không xóa gì ở đây, nên chuyển hỏng thì bấm lại được.
const MOI = "https://speakben.github.io";
const doc = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
let cua = null;
document.getElementById("sang").onclick = e => { cua = window.open(MOI + "/", "_blank"); if (cua) e.preventDefault(); };
addEventListener("message", e => {
  if (e.origin !== MOI || !cua || e.source !== cua) return;
  if (e.data?.viec === "san-sang") {
    // Chưa dùng mẫu mới thì gửi buổi trước và giọng đã chọn ở trang cũ.
    let duLieu = doc("anna_gia_dinh");
    if (!duLieu) { const id = Date.now().toString(36); duLieu = JSON.stringify({ v: 1, dang: id, nguoi: [{ id, ten: "Tôi", muc: 0, giong: doc("anna_giong") === "nu" ? "nu" : "nam", chuDe: "", ngay: {}, cau: [], truoc: doc("anna_buoi_truoc") }] }); }
    cua.postMessage({ viec: "chuyen-nha", khoa: doc("anna_khoa"), duLieu }, MOI);
  }
  if (e.data?.viec === "da-nhan") document.getElementById("loi").textContent = "Đã chuyển xong. Từ nay bạn mở speakben.github.io, có thể đóng trang này.";
});
