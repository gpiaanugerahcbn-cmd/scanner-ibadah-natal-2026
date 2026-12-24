import './style.css';
import { Html5Qrcode } from 'html5-qrcode';

const SCRIPT_URL = import.meta.env.VITE_SCRIPT_URL;
const PALETTE = ["#e21b3c", "#1368ce", "#d89e00", "#26890c", "#864cbf", "#0aa3a3"];

// Ibadah Natal: 25 Desember 2026
// Sesi 2 mulai 09:30 -> siapa saja yang hadir sebelum jam mulai Sesi 2 (< 09:30) masuk Sesi 1.
// =========================================================================
// PENGATURAN CEPAT HARI H (BISA DIUBAH SENDIRI TANPA UBAH LOGIKA LAIN)
// Format SESI2_START_TIME: "HH:MM" (24 jam, contoh "09:00" atau "09:30")
// Peserta yang check-in SEBELUM jam ini (< SESI2_START_TIME) masuk Sesi 1,
// sedangkan yang check-in MULAI jam ini (>= SESI2_START_TIME) masuk Sesi 2.
// =========================================================================
const EVENT_DATE = "2026-12-25";
const SESI2_START_TIME = "09:00";

function parseTimeToMinutes_(hhmm) {
    const match = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return 9 * 60 + 30;
    const h = Math.min(23, Math.max(0, parseInt(match[1], 10)));
    const m = Math.min(59, Math.max(0, parseInt(match[2], 10)));
    return h * 60 + m;
}

const SESI2_START_MINUTES = parseTimeToMinutes_(SESI2_START_TIME);
let dynamicCutoffMinutes = SESI2_START_MINUTES;

let html5QrCode = null;
let scannerRunning = false;
let handlingScan = false;
let currentScannedId = "";
let currentGroupInfo = null;
let cachedMembers = [];

let attendeesData = [];
let activeSessionFilter = "all";
let lastRenderKey = "";
let pollTimer = null;

window.showScreen = showScreen;
window.resetScanner = resetScanner;
window.confirmCheckIn = confirmCheckIn;
window.setSessionFilter = setSessionFilter;
window.renderAttendees = renderAttendees;

// ================= NAVIGASI =================
function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
    document.getElementById('screen-' + name).classList.remove('hidden');

    if (name === 'scan') {
        resetResult();
        startScanner();
    } else {
        stopScanner();
    }

    clearInterval(pollTimer);
    if (name === 'attendees') {
        loadAttendees();
        pollTimer = setInterval(loadAttendees, 5000);
    }
}

function resetResult() {
    document.getElementById('result-container').classList.add('hidden');
    document.getElementById('saved-receipt').classList.add('hidden');
    document.getElementById('receipt-checklist').innerHTML = "";
    currentGroupInfo = null;
    cachedMembers = [];
}

// ================= SCANNER =================
let currentCameraId = null;

function startScanner() {
    if (scannerRunning) return;
    if (!html5QrCode) html5QrCode = new Html5Qrcode("reader");
    handlingScan = false;

    const cameraSelect = document.getElementById("camera-select");

    Html5Qrcode.getCameras().then(devices => {
        if (devices && devices.length) {
            cameraSelect.innerHTML = "";
            devices.forEach((device, index) => {
                const option = document.createElement("option");
                option.value = device.id;
                option.text = device.label || `Kamera ${index + 1}`;
                cameraSelect.appendChild(option);
            });

            cameraSelect.style.display = devices.length > 1 ? "block" : "none";

            if (!currentCameraId) {
                currentCameraId = devices[devices.length - 1].id;
            }
            cameraSelect.value = currentCameraId;

            html5QrCode.start(
                currentCameraId,
                { fps: 10, qrbox: { width: 220, height: 220 } },
                onScanSuccess,
                onScanError
            ).then(() => {
                scannerRunning = true;
            }).catch(err => {
                console.error("Gagal start kamera:", err);
            });

            cameraSelect.onchange = async () => {
                if (scannerRunning) {
                    await html5QrCode.stop();
                    scannerRunning = false;
                }
                currentCameraId = cameraSelect.value;
                startScanner();
            };
        } else {
            fallbackStartCamera();
        }
    }).catch(err => {
        console.warn("Gagal mengambil list kamera:", err);
        fallbackStartCamera();
    });
}

function fallbackStartCamera() {
    html5QrCode.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        onScanSuccess,
        onScanError
    ).then(() => {
        scannerRunning = true;
    }).catch(err => {
        console.error("Gagal total membuka kamera:", err);
        alert("Gagal membuka kamera. Pastikan izin kamera sudah diberikan atau gunakan HTTPS / Localhost.");
    });
}

function stopScanner() {
    if (!html5QrCode || !scannerRunning) return Promise.resolve();
    return html5QrCode.stop()
        .then(() => { scannerRunning = false; })
        .catch(err => { console.error("Gagal stop scanner", err); scannerRunning = false; });
}

function onScanSuccess(decodedText) {
    if (handlingScan) return;
    handlingScan = true;

    stopScanner().then(() => {
        currentScannedId = decodedText;
        document.getElementById('scanned-id').innerText = decodedText;
        document.getElementById('saved-receipt').classList.add('hidden');
        document.getElementById('result-container').classList.remove('hidden');
        fetchDataFromSheet(decodedText);
    });
}

function onScanError() {}

function resetScanner() {
    resetResult();
    startScanner();
}

// ================= CHECK-IN & ROMBONGAN =================
function fetchDataFromSheet(id) {
    const container = document.getElementById('members-list-container');
    const btnConfirm = document.getElementById('btn-confirm');
    const pillEl = document.getElementById('group-sesi-pill');
    const metaEl = document.getElementById('group-meta');

    container.innerHTML = "<p style='font-size:13px; color:var(--text-muted); text-align:center; padding: 10px;'>Memeriksa data rombongan...</p>";
    btnConfirm.classList.add('hidden');
    pillEl.classList.add('hidden');
    metaEl.classList.add('hidden');

    fetch(`${SCRIPT_URL}?id=${encodeURIComponent(id)}`)
        .then(response => response.json())
        .then(data => {
            if (data.status === "success" && Array.isArray(data.members)) {
                currentGroupInfo = data;
                cachedMembers = data.members.map(m => ({ ...m }));

                if (data.sesi) {
                    pillEl.textContent = data.sesi.includes("2") ? "Sesi 2" : "Sesi 1";
                    pillEl.classList.remove('hidden');
                }

                const metaParts = [];
                if (data.email) metaParts.push(data.email);
                if (data.total_orang) metaParts.push(`${data.total_orang} orang`);
                if (Array.isArray(data.all_group_ids) && data.all_group_ids.length > 1) {
                    metaParts.push(`${data.all_group_ids.length} Group ID`);
                }
                if (metaParts.length > 0) {
                    metaEl.textContent = metaParts.join(" • ");
                    metaEl.classList.remove('hidden');
                }

                renderMembersList();
                btnConfirm.disabled = false;
                btnConfirm.innerText = "Simpan Perubahan Kehadiran";
                btnConfirm.classList.remove('hidden');
            } else {
                container.innerHTML = "<p style='font-size:13px; color:var(--crimson); text-align:center; font-weight:600;'>Rombongan / ID Tidak Ditemukan</p>";
            }
        })
        .catch(err => {
            console.error(err);
            alert("Gagal terhubung ke server Google Sheet.");
            resetScanner();
        });
}

function updateSelectedCounter() {
    const counterEl = document.getElementById('selected-count');
    if (!counterEl) return;
    const hadirCount = cachedMembers.filter(m => m.checkin_status === "Hadir").length;
    counterEl.textContent = `${hadirCount}/${cachedMembers.length} hadir`;
}

function renderMembersList() {
    const container = document.getElementById('members-list-container');
    container.innerHTML = "";

    cachedMembers.forEach((member, index) => {
        const row = document.createElement('div');
        row.className = 'member-row';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'member-name';
        nameSpan.innerText = member.nama;

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        const isHadir = (member.checkin_status === "Hadir");
        toggleBtn.className = `status-toggle-btn ${isHadir ? 'hadir' : 'belum'}`;
        toggleBtn.innerText = isHadir ? "Hadir" : "Belum Hadir";

        toggleBtn.onclick = () => {
            cachedMembers[index].checkin_status = (cachedMembers[index].checkin_status === "Hadir") ? "Belum" : "Hadir";
            renderMembersList();
        };

        row.appendChild(nameSpan);
        row.appendChild(toggleBtn);
        container.appendChild(row);
    });

    updateSelectedCounter();
}

function showSavedReceipt(updatesCount) {
    const receiptCard = document.getElementById('saved-receipt');
    const timeEl = document.getElementById('receipt-time');
    const listEl = document.getElementById('receipt-checklist');

    const now = new Date();
    const jamStr = now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const inferredSesi = (now.getHours() * 60 + now.getMinutes()) < SESI2_START_MINUTES ? "Sesi 1" : "Sesi 2";
    const hadirCount = cachedMembers.filter(m => m.checkin_status === "Hadir").length;

    timeEl.textContent = `${hadirCount} hadir • Dicatat ${jamStr} (${inferredSesi}) • ${updatesCount} baris diupdate`;
    listEl.innerHTML = "";

    cachedMembers.forEach(m => {
        const isHadir = m.checkin_status === "Hadir";
        const li = document.createElement('li');
        li.className = `receipt-item ${isHadir ? 'is-hadir' : 'is-belum'}`;

        const nameSpan = document.createElement('span');
        nameSpan.textContent = m.nama;

        const markSpan = document.createElement('span');
        markSpan.className = 'receipt-mark';
        markSpan.textContent = isHadir ? "☑ Hadir" : "☐ Belum";

        li.append(nameSpan, markSpan);
        listEl.appendChild(li);
    });

    receiptCard.classList.remove('hidden');
}

function confirmCheckIn() {
    const btnConfirm = document.getElementById('btn-confirm');
    btnConfirm.innerText = "Menyimpan...";
    btnConfirm.disabled = true;

    const updates = cachedMembers
        .filter(m => m.row_index)
        .map(m => ({
            row: m.row_index,
            status: m.checkin_status
        }));

    fetch(SCRIPT_URL, {
        method: "POST",
        body: JSON.stringify({
            scanned_id: currentScannedId,
            updates: updates
        })
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === "success_updated") {
            lastRenderKey = "";
            if (data.group && Array.isArray(data.group.members)) {
                currentGroupInfo = data.group;
                cachedMembers = data.group.members.map(m => ({ ...m }));
                renderMembersList();
            } else if (currentScannedId) {
                fetchDataFromSheet(currentScannedId);
            }
            btnConfirm.classList.add('hidden');
            showSavedReceipt(data.updated_count ?? updates.length);
        } else {
            alert("Gagal memperbarui status.");
            btnConfirm.innerText = "Simpan Perubahan Kehadiran";
            btnConfirm.disabled = false;
        }
    })
    .catch(err => {
        console.error(err);
        alert("Terjadi kesalahan jaringan.");
        btnConfirm.innerText = "Simpan Perubahan Kehadiran";
        btnConfirm.disabled = false;
    });
}

// ================= DAFTAR HADIR & LOGIKA SESI (25 DES 2026) =================
function extractTimestampParts_(rawTime) {
    if (!rawTime) return null;
    const str = String(rawTime).trim();

    const dateMatch = str.match(/(\d{4})-(\d{2})-(\d{2})/);
    const dateStr = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : "";

    const timeMatch = str.match(/(?:T|\s|^)(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?/);
    if (timeMatch) {
        const hh = parseInt(timeMatch[1], 10);
        const mm = parseInt(timeMatch[2], 10);
        if (hh >= 0 && hh < 24 && mm >= 0 && mm < 60) {
            return { dateStr, minutes: hh * 60 + mm };
        }
    }

    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        const yyyy = parsed.getFullYear();
        const mm = String(parsed.getMonth() + 1).padStart(2, "0");
        const dd = String(parsed.getDate()).padStart(2, "0");
        return {
            dateStr: `${yyyy}-${mm}-${dd}`,
            minutes: parsed.getHours() * 60 + parsed.getMinutes()
        };
    }

    return null;
}

function getRegisteredSessionBucket_(peserta) {
    const label = String(peserta.sesi || "").toLowerCase();
    if (label.includes("2") || label.includes("siang") || label.includes("09.30") || label.includes("09:30")) {
        return "sesi2";
    }
    return "sesi1";
}

/**
 * Jika timestamp bukan di hari H (EVENT_DATE = 2026-12-25), rujuk ke sesi pendaftar (mode test pra-hari-H).
 * Jika di hari H (2026-12-25), check-in sebelum SESI2_START_TIME masuk Sesi 1, mulai jam tersebut masuk Sesi 2.
 */
function resolveActualSession(peserta) {
    if (!peserta) return "sesi1";
    const rawTime = peserta.waktu_hadir || peserta.waktu || "";
    const parts = typeof extractTimestampParts_ === "function" ? extractTimestampParts_(rawTime) : null;

    if (parts && typeof parts.minutes === "number") {
        const cutoff = typeof dynamicCutoffMinutes === "number" ? dynamicCutoffMinutes : SESI2_START_MINUTES;
        return parts.minutes < cutoff ? "sesi1" : "sesi2";
    }

    const labelDihadiri = String(peserta.sesi_dihadiri || "").toLowerCase();
    if (labelDihadiri.includes("sesi 1") || labelDihadiri.includes("pagi")) return "sesi1";
    if (labelDihadiri.includes("sesi 2") || labelDihadiri.includes("siang")) return "sesi2";

    const label = String(peserta.sesi || "").toLowerCase();
    return (label.includes("2") || label.includes("siang") || label.includes("09.30") || label.includes("09:30"))
        ? "sesi2"
        : "sesi1";
}


function setSessionFilter(filterKey) {
    activeSessionFilter = filterKey;
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === filterKey);
    });
    renderAttendees();
}

function updateSessionCounts() {
    let count1 = 0;
    let count2 = 0;
    attendeesData.forEach(p => {
        if (resolveActualSession(p) === "sesi1") count1++;
        else count2++;
    });

    const elAll = document.getElementById('count-all');
    const el1 = document.getElementById('count-sesi1');
    const el2 = document.getElementById('count-sesi2');

    if (elAll) elAll.textContent = attendeesData.length;
    if (el1) el1.textContent = count1;
    if (el2) el2.textContent = count2;
}

function loadAttendees() {
    fetch(`${SCRIPT_URL}?action=list`)
        .then(async r => {
            const text = await r.text();
            try {
                return JSON.parse(text);
            } catch (e) {
                console.error("Respons action=list bukan JSON valid:", text);
                return null;
            }
        })
        .then(data => {
            if (!data || data.status !== "success") return;

            // Dukungan jaga-jaga kalau field-nya 'peserta' atau 'attendees'
            const rawList = Array.isArray(data.peserta)
                ? data.peserta
                : (Array.isArray(data.attendees) ? data.attendees : []);

            attendeesData = rawList;
            if (typeof data.cutoff_minutes === "number") {
                dynamicCutoffMinutes = data.cutoff_minutes;
            }

            updateSessionCounts();
            renderAttendees();
        })
        .catch(err => {
            console.error("Gagal memuat daftar hadir:", err);
        });
}

function colorFor(nama) {
    let h = 0;
    for (const ch of nama) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
}

const seenNames = new Set();
const PAGE_SIZE = 24;
let visibleCount = PAGE_SIZE;
let lastQuery = "";
let lastFilter = "";

function renderAttendees() {
    const searchEl = document.getElementById('search-input');
    const q = (searchEl ? searchEl.value : "").trim().toLowerCase();

    if (q !== lastQuery || activeSessionFilter !== lastFilter) {
        visibleCount = PAGE_SIZE;
        lastQuery = q;
        lastFilter = activeSessionFilter;
    }

    const normalizedList = (Array.isArray(attendeesData) ? attendeesData : []).map(item => {
        if (typeof item === "string") return { nama: item, sesi: "", waktu_hadir: "" };
        return {
            nama: String(item.nama || item.name || "").trim(),
            sesi: item.sesi || "",
            sesi_dihadiri: item.sesi_dihadiri || "",
            waktu_hadir: item.waktu_hadir || item.waktu || ""
        };
    }).filter(p => p.nama);

    const filteredBySession = normalizedList.filter(p => {
        if (activeSessionFilter === "all") return true;
        return resolveActualSession(p) === activeSessionFilter;
    });

    const filtered = filteredBySession.filter(p => p.nama.toLowerCase().includes(q));
    const shown = filtered.slice(0, visibleCount);

    const countEl = document.getElementById('attendee-count');
    if (countEl) countEl.innerText = filteredBySession.length;

    const grid = document.getElementById('attendee-grid');
    const empty = document.getElementById('empty-state');
    if (!grid || !empty) return;

    grid.innerHTML = "";

    if (filteredBySession.length === 0) {
        empty.classList.remove('hidden');
        grid.classList.add('hidden');
        return;
    }
    empty.classList.add('hidden');
    grid.classList.remove('hidden');

    if (filtered.length === 0) {
        const msg = document.createElement('p');
        msg.className = 'no-match';
        msg.textContent = `Tidak ada nama "${q}" yang hadir`;
        grid.appendChild(msg);
        return;
    }

    shown.forEach(p => {
        const isNew = !seenNames.has(p.nama);
        seenNames.add(p.nama);

        const actualSesi = resolveActualSession(p);

        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.style.background = colorFor(p.nama);
        if (!isNew) tile.style.animation = 'none';

        const img = document.createElement('img');
        img.src = avatarUrl(p.nama);
        img.alt = '';
        img.loading = 'lazy';

        const name = document.createElement('div');
        name.className = 'tile-name';
        name.textContent = p.nama;

        const sesiTag = document.createElement('span');
        sesiTag.className = 'tile-sesi';
        sesiTag.textContent = actualSesi === "sesi1" ? "Sesi 1" : "Sesi 2";

        tile.append(img, name, sesiTag);
        grid.appendChild(tile);
    });

    const remaining = filtered.length - visibleCount;
    if (remaining > 0) {
        const btn = document.createElement('button');
        btn.className = 'more-btn';
        btn.textContent = `Tampilkan lebih banyak (${remaining} lagi)`;
        btn.onclick = () => {
            visibleCount += PAGE_SIZE;
            renderAttendees();
        };
        grid.appendChild(btn);
    }
}

const AVATAR_VERSION = "10.x";
const AVATAR_STYLE = "personas";
const AVATAR_EXTRA = "";

function avatarUrl(nama) {
    const extra = AVATAR_EXTRA ? `&${AVATAR_EXTRA}` : "";
    return `https://api.dicebear.com/${AVATAR_VERSION}/${AVATAR_STYLE}/svg?seed=${encodeURIComponent(nama)}${extra}`;
}

window.onload = () => showScreen('menu');