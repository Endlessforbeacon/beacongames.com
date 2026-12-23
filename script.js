// --- FIREBASE & GEMINI CONFIGURATION ---
const firebaseConfig = {
    apiKey: "AIzaSyDqUVMnve0RMjJKXOxzDmzvyhYD_9GH3TA",
    authDomain: "beacon-games-bd42e.firebaseapp.com",
    databaseURL: "https://beacon-games-bd42e-default-rtdb.firebaseio.com",
    projectId: "beacon-games-bd42e",
    storageBucket: "beacon-games-bd42e.firebasestorage.app",
    messagingSenderId: "23547127749",
    appId: "1:23547127749:web:e2e71933f50237e75e8dac"
};

// Inisialisasi Firebase
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.database();

// Gemini API Key
const GEMINI_API_KEY = "AQ.Ab8RN6KsK2heveLFGzUNpwUiBuvksJo8vI2FZxKKCdE51HXHgQ";

// --- DATA MASTER GAME ---
// Kosongkan atau isi dengan game berstatus Coming Soon untuk kondisi katalog belum rilis.
// Begitu muncul minimal 1 game dengan isComingSoon: false (sudah rilis), katalog otomatis tersedia untuk diunduh.
const GAMES_DATA = [];

function isGameComingSoon(game) {
    if (!game) return false;
    if (game.isComingSoon === true) return true;
    if (game.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(game.releaseDate)) {
        const today = new Date().toISOString().slice(0, 10);
        return game.releaseDate > today;
    }
    return false;
}

function formatReleaseDate(releaseDate) {
    if (!releaseDate) return "Segera Hadir";
    if (/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
        const [year, month, day] = releaseDate.split("-").map(Number);
        const dateObj = new Date(year, month - 1, day);
        return dateObj.toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }
    return releaseDate;
}

// --- APP STATE MANAGEMENT ---
let state = {
    currentUser: null,
    userEmail: null,
    currentUid: null,
    ownedGames: JSON.parse(localStorage.getItem('beacon_library')) || [],
    wishlist: JSON.parse(localStorage.getItem('beacon_wishlist')) || [],
    reminders: JSON.parse(localStorage.getItem('beacon_reminders')) || [],
    comments: JSON.parse(localStorage.getItem('beacon_comments')) || {},
    autoUpdate: JSON.parse(localStorage.getItem('beacon_autoupdate')) || false,
    selectedGameId: null
};

// --- INITIALIZATION ---
document.addEventListener("DOMContentLoaded", () => {
    initUI();
    renderCatalog();
    setupNavigation();
    checkAutoUpdateBackground();
    listenAllCommentsFromFirebase();

    auth.onAuthStateChanged(async (user) => {
        if (user) {
            state.currentUser = user.displayName || user.email.split('@')[0];
            state.userEmail = user.email || null;
            state.currentUid = user.uid;
            updateUserDisplay();
            await syncUserDataFromFirebase(user.uid);
        } else {
            state.currentUser = null;
            state.userEmail = null;
            state.currentUid = null;
            updateUserDisplay();
            if (document.getElementById("page-profile")?.classList.contains("active")) {
                renderProfilePage();
            }
        }
    });
});

// --- SINKRONISASI FIREBASE REALTIME DATABASE ---
async function syncUserDataFromFirebase(uid) {
    try {
        const userRef = db.ref(`users/${uid}`);
        const snapshot = await userRef.once("value");
        const cloudData = snapshot.val();

        if (cloudData) {
            const cloudLibrary = Array.isArray(cloudData.library) ? cloudData.library : [];
            const cloudWishlist = Array.isArray(cloudData.wishlist) ? cloudData.wishlist : [];
            const cloudReminders = Array.isArray(cloudData.reminders) ? cloudData.reminders : [];

            state.ownedGames = Array.from(new Set([...state.ownedGames, ...cloudLibrary]));
            state.wishlist = Array.from(new Set([...state.wishlist, ...cloudWishlist]));
            state.reminders = Array.from(new Set([...state.reminders, ...cloudReminders]));

            if (typeof cloudData.autoUpdate === "boolean") {
                state.autoUpdate = cloudData.autoUpdate;
                document.getElementById("global-autoupdate").checked = state.autoUpdate;
                localStorage.setItem('beacon_autoupdate', JSON.stringify(state.autoUpdate));
            }
        }

        localStorage.setItem('beacon_library', JSON.stringify(state.ownedGames));
        localStorage.setItem('beacon_wishlist', JSON.stringify(state.wishlist));
        localStorage.setItem('beacon_reminders', JSON.stringify(state.reminders));
        updateWishlistBadge();
        await saveUserDataToFirebase();

        const activePage = document.querySelector(".page-section.active")?.id;
        if (activePage === "page-library") renderLibrary();
        if (activePage === "page-wishlist") renderWishlistPage();
        if (activePage === "page-profile") renderProfilePage();
        if (activePage === "page-detail" && state.selectedGameId) {
            const currentGame = GAMES_DATA.find(g => g.id === state.selectedGameId);
            if (currentGame) {
                renderActionButton(currentGame);
                updateWishlistDetailButton(currentGame.id);
            }
        }
    } catch (err) {
        console.error("Gagal sinkronisasi data user:", err);
    }
}

async function saveUserDataToFirebase() {
    localStorage.setItem('beacon_library', JSON.stringify(state.ownedGames));
    localStorage.setItem('beacon_wishlist', JSON.stringify(state.wishlist));
    localStorage.setItem('beacon_reminders', JSON.stringify(state.reminders));
    localStorage.setItem('beacon_autoupdate', JSON.stringify(state.autoUpdate));

    if (!state.currentUid) return;
    try {
        await db.ref(`users/${state.currentUid}`).update({
            library: state.ownedGames,
            wishlist: state.wishlist,
            reminders: state.reminders,
            autoUpdate: state.autoUpdate,
            updatedAt: Date.now()
        });
    } catch (err) {
        console.error("Gagal menyimpan ke Firebase:", err);
    }
}

function listenAllCommentsFromFirebase() {
    db.ref("comments").on("value", (snapshot) => {
        const cloudComments = snapshot.val() || {};
        const formatted = {};

        Object.keys(cloudComments).forEach((gameId) => {
            const entries = Object.values(cloudComments[gameId] || {});
            formatted[gameId] = entries.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        });

        state.comments = formatted;
        localStorage.setItem('beacon_comments', JSON.stringify(state.comments));

        if (state.selectedGameId && document.getElementById("page-detail")?.classList.contains("active")) {
            renderComments(state.selectedGameId);
        }
    });
}

function initUI() {
    updateUserDisplay();
    const autoUpdateCheckbox = document.getElementById("global-autoupdate");
    autoUpdateCheckbox.checked = state.autoUpdate;
    autoUpdateCheckbox.addEventListener("change", (e) => {
        state.autoUpdate = e.target.checked;
        const profileToggle = document.getElementById("profile-autoupdate-toggle");
        if (profileToggle) profileToggle.checked = state.autoUpdate;
        saveUserDataToFirebase();
        showToast(state.autoUpdate ? "Auto-Update Game Aktif" : "Auto-Update Dinonaktifkan");
    });
    updateWishlistBadge();
}

function updateUserDisplay() {
    const userBtn = document.getElementById("username-display");
    userBtn.innerText = state.currentUser ? state.currentUser : "Masuk";
}

function setupNavigation() {
    document.querySelectorAll(".nav-item").forEach(item => {
        item.addEventListener("click", (e) => {
            e.preventDefault();
            navigateTo(item.getAttribute("data-page"));
        });
    });

    document.getElementById("user-btn").addEventListener("click", () => {
        if (state.currentUser) {
            navigateTo("profile");
        } else {
            openAuthModal();
        }
    });
}

function navigateTo(pageName) {
    if (pageName !== "detail") {
        const trailerFrame = document.getElementById("detail-trailer");
        if (trailerFrame) trailerFrame.src = "";
    }

    document.querySelectorAll(".page-section").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));

    const targetPage = document.getElementById(`page-${pageName}`);
    if (targetPage) targetPage.classList.add("active");

    const targetNav = document.querySelector(`.nav-item[data-page="${pageName}"]`);
    if (targetNav) targetNav.classList.add("active");

    if (pageName === 'library') renderLibrary();
    if (pageName === 'wishlist') renderWishlistPage();
    if (pageName === 'profile') renderProfilePage();
}

// --- HALAMAN PROFIL & PENGATURAN AKUN ---
function renderProfilePage() {
    const guestNotice = document.getElementById("profile-guest-notice");
    const content = document.getElementById("profile-content");
    if (!guestNotice || !content) return;

    if (!state.currentUser || !state.currentUid) {
        guestNotice.style.display = "flex";
        content.style.display = "none";
        return;
    }

    guestNotice.style.display = "none";
    content.style.display = "block";

    document.getElementById("profile-username").innerText = state.currentUser;
    document.getElementById("profile-email").innerText = state.userEmail || "Akun Beacon Games";
    document.getElementById("profile-displayname-input").value = state.currentUser;
    document.getElementById("profile-autoupdate-toggle").checked = Boolean(state.autoUpdate);

    document.getElementById("stat-library").innerText = state.ownedGames.length;
    document.getElementById("stat-wishlist").innerText = state.wishlist.length;
    document.getElementById("stat-reminders").innerText = state.reminders.length;

    renderProfileReminders();
}

function renderProfileReminders() {
    const container = document.getElementById("profile-reminders-list");
    if (!container) return;

    if (!Array.isArray(state.reminders) || state.reminders.length === 0) {
        container.innerHTML = "<p style='color:var(--text-muted)'>Belum ada pengingat rilis yang diaktifkan.</p>";
        return;
    }

    container.innerHTML = state.reminders.map(gameId => {
        const game = GAMES_DATA.find(g => g.id === gameId);
        const title = game ? game.title : `Game (${gameId})`;
        const dateLabel = game && isGameComingSoon(game)
            ? `Rilis: ${formatReleaseDate(game.releaseDate)}`
            : "Status: Terdaftar di Pengingat";

        return `
            <div class="reminder-item">
                <div>
                    <strong>${title}</strong>
                    <div class="profile-subtext">${dateLabel}</div>
                </div>
                <button type="button" class="btn btn-outline" onclick="removeReminder('${gameId}')">
                    <i class="fa-solid fa-bell-slash"></i> Batalkan
                </button>
            </div>
        `;
    }).join("");
}

async function removeReminder(gameId) {
    state.reminders = state.reminders.filter(id => id !== gameId);
    await saveUserDataToFirebase();
    renderProfileReminders();
    const statEl = document.getElementById("stat-reminders");
    if (statEl) statEl.innerText = state.reminders.length;
    showToast("Pengingat rilis dibatalkan.");
}

async function handleSaveProfileSettings(e) {
    e.preventDefault();
    if (!auth.currentUser) {
        return openAuthModal("Login terlebih dahulu untuk menyimpan pengaturan profil.");
    }

    const inputEl = document.getElementById("profile-displayname-input");
    const toggleEl = document.getElementById("profile-autoupdate-toggle");
    const newUsername = inputEl ? inputEl.value.trim() : "";

    if (newUsername.length < 2) {
        return showToast("Username minimal 2 karakter.");
    }

    try {
        await auth.currentUser.updateProfile({ displayName: newUsername });
        state.currentUser = newUsername;
        state.autoUpdate = Boolean(toggleEl?.checked);

        const globalToggle = document.getElementById("global-autoupdate");
        if (globalToggle) globalToggle.checked = state.autoUpdate;

        updateUserDisplay();
        await saveUserDataToFirebase();
        renderProfilePage();
        showToast("Pengaturan profil berhasil disimpan!");
    } catch (err) {
        showToast("Gagal memperbarui profil.");
    }
}

// --- LOGIKA BEACON GAMES ACCOUNT (SMART LOGIN & SIGN UP) ---
function togglePasswordVisibility(inputId, btnElement) {
    const input = document.getElementById(inputId);
    if (!input) return;

    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";

    const icon = btnElement?.querySelector("i");
    if (icon) {
        icon.className = isPassword ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
    }
}

function openAuthModal(hintMessage = "") {
    const modal = document.getElementById("modal-account");
    const loggedView = document.getElementById("user-logged-view");
    const formLogin = document.getElementById("form-login");
    const formSignup = document.getElementById("form-signup");
    const authTabs = document.querySelector(".auth-tabs");
    const hintEl = document.getElementById("auth-context-hint");

    if (hintEl) {
        hintEl.innerText = hintMessage || "Saat ini kamu harus login ke Beacon Games Account untuk menyinkronkan Library, Wishlist, dan fitur komunitas.";
    }

    if (state.currentUser) {
        loggedView.style.display = "block";
        formLogin.style.display = "none";
        formSignup.style.display = "none";
        authTabs.style.display = "none";
        document.getElementById("logged-username-display").innerText = state.currentUser;
    } else {
        loggedView.style.display = "none";
        authTabs.style.display = "flex";
        switchAuthTab('login');
    }

    modal.style.display = "flex";
}

function switchAuthTab(type) {
    const tabLogin = document.getElementById("tab-login-btn");
    const tabSignup = document.getElementById("tab-signup-btn");
    const formLogin = document.getElementById("form-login");
    const formSignup = document.getElementById("form-signup");

    if (type === 'login') {
        tabLogin.classList.add("active");
        tabSignup.classList.remove("active");
        formLogin.classList.add("active");
        formSignup.classList.remove("active");
    } else {
        tabSignup.classList.add("active");
        tabLogin.classList.remove("active");
        formSignup.classList.add("active");
        formLogin.classList.remove("active");
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value.trim();

    try {
        const userCredential = await auth.signInWithEmailAndPassword(email, password);
        closeModal('modal-account');
        showToast(`Selamat datang kembali di Beacon Games Account, ${userCredential.user.displayName || userCredential.user.email}!`);
        document.getElementById("form-login").reset();
    } catch (error) {
        showToast(`Login Gagal: ${error.message}`);
    }
}

async function handleSignUp(e) {
    e.preventDefault();
    const username = document.getElementById("signup-username").value.trim();
    const email = document.getElementById("signup-email").value.trim();
    const password = document.getElementById("signup-password").value.trim();

    try {
        const userCredential = await auth.createUserWithEmailAndPassword(email, password);
        await userCredential.user.updateProfile({ displayName: username });

        state.currentUser = username;
        state.userEmail = email;
        state.currentUid = userCredential.user.uid;
        updateUserDisplay();
        await saveUserDataToFirebase();

        closeModal('modal-account');
        showToast(`Beacon Games Account berhasil dibuat! Selamat datang, ${username}!`);
        document.getElementById("form-signup").reset();
    } catch (error) {
        showToast(`Pendaftaran Gagal: ${error.message}`);
    }
}

async function handleLogout() {
    try {
        await auth.signOut();
        closeModal('modal-account');
        showToast("Berhasil keluar dari Beacon Games Account.");
    } catch (error) {
        showToast("Gagal melakukan logout.");
    }
}

// --- GEMINI AI ASSISTANT ---
function toggleAIChat() {
    const widget = document.getElementById("ai-chat-widget");
    widget.style.display = (widget.style.display === "flex") ? "none" : "flex";
}

function handleAIPress(e) {
    if (e.key === "Enter") sendAIMessage();
}

async function sendAIMessage() {
    const input = document.getElementById("ai-input");
    const message = input.value.trim();
    if (!message) return;

    appendMessage(message, "user");
    input.value = "";

    const loadingId = appendMessage("Beacon AI sedang berpikir...", "bot");

    try {
        let currentGameContext = "";
        if (state.selectedGameId) {
            const currentGame = GAMES_DATA.find(g => g.id === state.selectedGameId);
            if (currentGame) {
                const statusLabel = isGameComingSoon(currentGame)
                    ? `Coming Soon (Rilis: ${formatReleaseDate(currentGame.releaseDate)})`
                    : "Sudah Rilis";
                currentGameContext = `Pengguna saat ini sedang melihat detail game: ${currentGame.title} (${currentGame.genre}, Developer: ${currentGame.developer || "Beacon Games"}, Status: ${statusLabel}).`;
            }
        }

        const systemPrompt = `Anda adalah Beacon AI, asisten virtual launcher 'Beacon Games'. ${currentGameContext} Tugas Anda adalah memberikan bantuan panduan game (walkthrough), instruksi modding, serta rekomendasi game. Berikan jawaban yang ringkas dan bersahabat dalam Bahasa Indonesia.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\nPertanyaan User: ${message}` }] }]
            })
        });

        const data = await response.json();
        const botReply = data.candidates[0].content.parts[0].text;
        document.getElementById(loadingId).innerText = botReply;
    } catch (error) {
        document.getElementById(loadingId).innerText = "Gagal terhubung ke AI. Pastikan API Key Gemini valid.";
    }
}

function appendMessage(text, sender) {
    const chatContainer = document.getElementById("ai-chat-messages");
    const msgDiv = document.createElement("div");
    const id = "msg-" + Date.now();
    msgDiv.id = id;
    msgDiv.className = `ai-msg ${sender}`;
    msgDiv.innerText = text;
    chatContainer.appendChild(msgDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    return id;
}

// --- INTERACTIVE VOICE SEARCH ---
function startVoiceSearch() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return showToast("Browser tidak mendukung Speech Recognition.");

    const recognition = new SpeechRecognition();
    recognition.lang = "id-ID";
    const voiceBtn = document.getElementById("btn-voice-search");

    recognition.onstart = () => {
        voiceBtn.classList.add("listening");
        showToast("🎙️ Bicara sekarang...");
    };

    recognition.onresult = async (event) => {
        const transcript = event.results[0][0].transcript;
        voiceBtn.classList.remove("listening");
        showToast(`Mendengar: "${transcript}"`);
        processVoiceCommandWithAI(transcript);
    };

    recognition.onerror = () => {
        voiceBtn.classList.remove("listening");
        showToast("Suara tidak terdeteksi.");
    };

    recognition.start();
}

async function processVoiceCommandWithAI(command) {
    if (GAMES_DATA.length === 0) {
        return showToast("Saat ini belum ada game yang rilis di Beacon Games.");
    }

    showToast("Mencari game via AI...");
    const gameTitles = GAMES_DATA.map(g => g.title).join(", ");
    const prompt = `Daftar Game: [${gameTitles}]. Input suara user: "${command}". Tentukan judul game MANA yang paling cocok. Hanya kembalikan JUDUL EXACT GAME tanpa penjelasan tambahan. Jika tidak ada yang cocok, balaskan "NONE".`;

    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] })
        });

        const data = await response.json();
        const matchedTitle = data.candidates[0].content.parts[0].text.trim();
        const foundGame = GAMES_DATA.find(g => g.title.toLowerCase() === matchedTitle.toLowerCase());

        if (foundGame) {
            showToast(`Membuka: ${foundGame.title}`);
            openGameDetail(foundGame.id);
        } else {
            showToast("Game tidak ditemukan.");
        }
    } catch (err) {
        showToast("Gagal memproses AI Voice.");
    }
}

// --- HERO BANNER, RENDER KATALOG & COMING SOON ---
function syncHeroBanner(availableGames, comingSoonGames) {
    const heroTitle = document.getElementById("hero-title");
    const heroDesc = document.getElementById("hero-desc");
    const heroActions = document.querySelector(".hero-actions");
    if (!heroTitle || !heroDesc || !heroActions) return;

    const featuredGame = availableGames[0] || comingSoonGames[0] || null;
    if (!featuredGame) {
        heroTitle.innerText = "Beacon Games Hub";
        heroDesc.innerText = "Saat ini belum ada game yang rilis di Beacon Games. Nantikan peluncuran game perdana kami!";
        heroActions.innerHTML = "";
        return;
    }

    heroTitle.innerText = featuredGame.title;
    heroDesc.innerText = featuredGame.desc;
    heroActions.innerHTML = `
        <button type="button" class="btn btn-primary" onclick="openGameDetail('${featuredGame.id}')">
            <i class="fa-solid fa-circle-info"></i> Lihat Detail
        </button>
        <button type="button" class="btn btn-secondary" onclick="toggleWishlist('${featuredGame.id}')">
            <i class="fa-solid fa-heart"></i> + Wishlist
        </button>
    `;
}

function renderCatalog() {
    const catalogContainer = document.getElementById("catalog-grid");
    const comingSoonContainer = document.getElementById("coming-soon-grid");

    if (catalogContainer) catalogContainer.innerHTML = "";
    if (comingSoonContainer) comingSoonContainer.innerHTML = "";

    const availableGames = GAMES_DATA.filter(g => !isGameComingSoon(g));
    const comingSoonGames = GAMES_DATA.filter(g => isGameComingSoon(g));

    syncHeroBanner(availableGames, comingSoonGames);

    if (catalogContainer) {
        if (availableGames.length === 0) {
            const detailNote = comingSoonGames.length > 0
                ? `Belum ada game yang tersedia untuk diunduh saat ini. Game yang sudah dijadwalkan berstatus Coming Soon (${comingSoonGames.length} judul) di bawah hingga waktunya dirilis.`
                : "Katalog game saat ini kosong sehingga belum ada game yang tersedia untuk diunduh. Begitu minimal 1 game rilis, katalog akan otomatis tersedia untuk diunduh.";

            catalogContainer.innerHTML = `
                <div class="empty-catalog-alert" role="alert">
                    <i class="fa-solid fa-circle-exclamation"></i>
                    <h3>Saat ini belum ada game yang rilis di Beacon Games</h3>
                    <p>${detailNote}</p>
                </div>
            `;
        } else {
            availableGames.forEach(game => {
                const card = document.createElement("div");
                card.className = "game-card";
                card.onclick = () => openGameDetail(game.id);

                const priceText = game.isFree ? "Gratis" : `Rp ${game.price.toLocaleString("id-ID")}`;

                card.innerHTML = `
                    <img src="${game.cover}" class="card-img" alt="${game.title}">
                    <div class="card-body">
                        <h3 class="card-title">${game.title}</h3>
                        <span class="badge-genre">${game.genre}</span>
                        <div class="card-price">${priceText}</div>
                    </div>
                `;
                catalogContainer.appendChild(card);
            });
        }
    }

    if (comingSoonContainer) {
        if (comingSoonGames.length === 0) {
            comingSoonContainer.innerHTML = "<p style='color:var(--text-muted)'>Belum ada judul game Coming Soon saat ini.</p>";
        } else {
            comingSoonGames.forEach(game => {
                const card = document.createElement("div");
                card.className = "game-card is-coming-soon";
                card.onclick = () => openGameDetail(game.id);

                card.innerHTML = `
                    <img src="${game.cover}" class="card-img" alt="${game.title}">
                    <div class="card-body">
                        <span class="badge-coming-soon"><i class="fa-solid fa-clock"></i> Coming Soon</span>
                        <h3 class="card-title">${game.title}</h3>
                        <span class="badge-genre">${game.genre}</span>
                        <div class="coming-soon-date"><i class="fa-regular fa-calendar"></i> Rilis: ${formatReleaseDate(game.releaseDate)}</div>
                    </div>
                `;
                comingSoonContainer.appendChild(card);
            });
        }
    }
}

function renderMediaGallery(game) {
    const thumbsContainer = document.getElementById("media-thumbs");
    const trailerFrame = document.getElementById("detail-trailer");
    const screenshotView = document.getElementById("detail-screenshot-view");
    if (!thumbsContainer || !trailerFrame || !screenshotView) return;

    const screenshots = Array.isArray(game.screenshots) && game.screenshots.length > 0
        ? game.screenshots
        : [game.cover];

    thumbsContainer.innerHTML = "";

    const trailerThumb = document.createElement("button");
    trailerThumb.type = "button";
    trailerThumb.className = "thumb-btn active";
    trailerThumb.innerHTML = `<div class="thumb-video-badge"><i class="fa-solid fa-play"></i><span>Trailer</span></div>`;
    trailerThumb.onclick = () => {
        document.querySelectorAll(".thumb-btn").forEach(btn => btn.classList.remove("active"));
        trailerThumb.classList.add("active");
        screenshotView.style.display = "none";
        trailerFrame.style.display = "block";
        trailerFrame.src = game.trailer || "";
    };
    thumbsContainer.appendChild(trailerThumb);

    screenshots.forEach((imgUrl, index) => {
        const shotThumb = document.createElement("button");
        shotThumb.type = "button";
        shotThumb.className = "thumb-btn";
        shotThumb.innerHTML = `<img src="${imgUrl}" alt="${game.title} Screenshot ${index + 1}">`;
        shotThumb.onclick = () => {
            document.querySelectorAll(".thumb-btn").forEach(btn => btn.classList.remove("active"));
            shotThumb.classList.add("active");
            trailerFrame.src = "";
            trailerFrame.style.display = "none";
            screenshotView.src = imgUrl;
            screenshotView.style.display = "block";
        };
        thumbsContainer.appendChild(shotThumb);
    });

    screenshotView.style.display = "none";
    trailerFrame.style.display = "block";
    trailerFrame.src = game.trailer || "";
}

function openGameDetail(gameId) {
    state.selectedGameId = gameId;
    const game = GAMES_DATA.find(g => g.id === gameId);
    if (!game) return;

    const comingSoon = isGameComingSoon(game);
    const formattedDate = formatReleaseDate(game.releaseDate);
    const hasExternalDeveloper = Boolean(game.isThirdParty) || (game.developer && game.developer.toLowerCase() !== "beacon games");

    document.getElementById("detail-title").innerText = game.title;
    document.getElementById("detail-genre").innerText = game.genre;

    const releaseBadge = document.getElementById("detail-release-badge");
    if (releaseBadge) {
        releaseBadge.innerText = comingSoon ? "Coming Soon" : "Sudah Rilis";
        releaseBadge.className = `badge-release-status ${comingSoon ? "coming-soon" : ""}`;
    }

    const devEl = document.getElementById("detail-developer");
    if (devEl) devEl.innerText = game.developer || "Beacon Games";

    const publisherBox = document.getElementById("detail-publisher-box");
    const publisherEl = document.getElementById("detail-publisher");
    if (publisherBox && publisherEl) {
        if (hasExternalDeveloper) {
            publisherBox.style.display = "flex";
            publisherEl.innerText = game.publisher || "Beacon Games";
        } else {
            publisherBox.style.display = "none";
        }
    }

    const releaseDateEl = document.getElementById("detail-release-date");
    if (releaseDateEl) {
        releaseDateEl.innerText = comingSoon
            ? formattedDate
            : (game.releaseDate && game.releaseDate !== "Sudah Rilis" ? formattedDate : "Sudah Dirilis");
    }

    document.getElementById("detail-description").innerText = game.desc;
    document.getElementById("detail-price").innerText = comingSoon
        ? "Coming Soon"
        : (game.isFree ? "Gratis" : `Rp ${game.price.toLocaleString("id-ID")}`);

    const releaseNoteEl = document.getElementById("detail-release-note");
    if (releaseNoteEl) {
        releaseNoteEl.innerText = comingSoon
            ? `Game ini masih berstatus Coming Soon dan belum tersedia untuk diunduh. Jadwal rilis: ${formattedDate}.`
            : "Tersedia di Beacon Games dan siap ditambahkan ke Library untuk diunduh.";
    }

    document.getElementById("spec-os").innerText = game.specs.os;
    document.getElementById("spec-cpu").innerText = game.specs.cpu;
    document.getElementById("spec-ram").innerText = game.specs.ram;
    document.getElementById("spec-gpu").innerText = game.specs.gpu;
    document.getElementById("spec-storage").innerText = game.specs.storage;

    document.getElementById("achievements-count").innerText = game.achievements.length;
    document.getElementById("detail-achievements").innerHTML = game.achievements.map(a => `
        <div class="achievement-card">
            <i class="fa-solid fa-trophy"></i>
            <div><strong>${a.name}</strong><br><small>${a.desc}</small></div>
        </div>
    `).join('');

    renderMediaGallery(game);
    updateWishlistDetailButton(game.id);
    renderActionButton(game);
    renderComments(gameId);
    navigateTo("detail");
}

function renderActionButton(game) {
    const container = document.getElementById("purchase-action-container");

    if (isGameComingSoon(game)) {
        container.innerHTML = `
            <button type="button" class="btn btn-full btn-coming-soon-locked" disabled>
                <i class="fa-solid fa-clock"></i> Coming Soon
            </button>
        `;
        return;
    }

    const isOwned = state.ownedGames.includes(game.id);

    if (isOwned) {
        container.innerHTML = `<button type="button" class="btn btn-primary btn-full" onclick="downloadGame('${game.id}')"><i class="fa-solid fa-download"></i> Unduh / Mainkan</button>`;
    } else if (game.isFree) {
        container.innerHTML = `<button type="button" class="btn btn-primary btn-full" onclick="claimFreeGame('${game.id}')"><i class="fa-solid fa-plus"></i> Klaim Ke Library</button>`;
    } else {
        container.innerHTML = `<button type="button" class="btn btn-primary btn-full" onclick="openPaymentModal()"><i class="fa-solid fa-cart-shopping"></i> Beli Sekarang</button>`;
    }
}

function updateWishlistDetailButton(gameId) {
    const btn = document.getElementById("btn-wishlist-detail");
    if (!btn) return;
    const isSaved = state.wishlist.includes(gameId);
    btn.innerHTML = isSaved
        ? `<i class="fa-solid fa-bookmark"></i> Tersimpan di Wishlist`
        : `<i class="fa-regular fa-bookmark"></i> Tambah ke Wishlist`;
}

function openPaymentModal() {
    const game = GAMES_DATA.find(g => g.id === state.selectedGameId);
    if (!game) return;

    if (isGameComingSoon(game)) {
        return showToast(`${game.title} masih Coming Soon dan belum bisa dibeli.`);
    }

    if (!state.currentUser) {
        showToast("Login ke Beacon Games Account terlebih dahulu!");
        openAuthModal(`Saat ini kamu harus login ke Beacon Games Account untuk membeli ${game.title}.`);
        return;
    }

    document.getElementById("pay-amount").innerText = `Rp ${game.price.toLocaleString("id-ID")}`;
    document.getElementById("modal-payment").style.display = "flex";
}

async function processPayment() {
    const gameId = state.selectedGameId;
    const game = GAMES_DATA.find(g => g.id === gameId);
    if (!game || isGameComingSoon(game)) {
        closeModal('modal-payment');
        return showToast("Game belum dirilis dan tidak dapat ditambahkan ke Library.");
    }

    if (!state.ownedGames.includes(gameId)) {
        state.ownedGames.push(gameId);
        await saveUserDataToFirebase();
    }
    closeModal('modal-payment');
    showToast("Pembayaran Berhasil! Game ditambahkan ke Library.");
    renderActionButton(game);
}

async function claimFreeGame(gameId) {
    const game = GAMES_DATA.find(g => g.id === gameId);
    if (!game || isGameComingSoon(game)) {
        return showToast("Game masih Coming Soon dan belum bisa diklaim.");
    }

    if (!state.currentUser) {
        showToast("Login ke Beacon Games Account terlebih dahulu!");
        openAuthModal(`Saat ini kamu harus login ke Beacon Games Account untuk mengklaim ${game.title} ke Library.`);
        return;
    }

    if (!state.ownedGames.includes(gameId)) {
        state.ownedGames.push(gameId);
        await saveUserDataToFirebase();
    }
    showToast("Game berhasil diklaim!");
    renderActionButton(game);
}

function downloadGame(gameIdOrTitle) {
    const availableGames = GAMES_DATA.filter(g => !isGameComingSoon(g));
    if (availableGames.length === 0) {
        return showToast("Saat ini belum ada game yang rilis di Beacon Games untuk diunduh.");
    }

    const game = GAMES_DATA.find(g => g.id === gameIdOrTitle || g.title === gameIdOrTitle);
    if (game && isGameComingSoon(game)) {
        return showToast(`${game.title} masih Coming Soon dan belum bisa diunduh.`);
    }
    const title = game ? game.title : gameIdOrTitle;
    showToast(`Memulai pengunduhan file installer untuk ${title}...`);
}

async function toggleWishlist(gameId) {
    const idx = state.wishlist.indexOf(gameId);
    if (idx > -1) {
        state.wishlist.splice(idx, 1);
        showToast("Dihapus dari Wishlist");
    } else {
        state.wishlist.push(gameId);
        showToast("Ditambahkan ke Wishlist!");
    }
    await saveUserDataToFirebase();
    updateWishlistBadge();
    if (state.selectedGameId === gameId) {
        updateWishlistDetailButton(gameId);
    }
    if (document.getElementById("page-wishlist")?.classList.contains("active")) {
        renderWishlistPage();
    }
}

function toggleWishlistCurrent() {
    if (state.selectedGameId) toggleWishlist(state.selectedGameId);
}

function updateWishlistBadge() {
    document.getElementById("wishlist-count").innerText = state.wishlist.length;
}

async function setReminder(gameId = state.selectedGameId) {
    if (!gameId) return;
    const game = GAMES_DATA.find(g => g.id === gameId);

    if (!state.reminders.includes(gameId)) {
        state.reminders.push(gameId);
    }
    if (!state.wishlist.includes(gameId)) {
        state.wishlist.push(gameId);
        updateWishlistBadge();
        if (state.selectedGameId === gameId) {
            updateWishlistDetailButton(gameId);
        }
    }

    await saveUserDataToFirebase();
    showToast(`Pengingat rilis diaktifkan untuk ${game ? game.title : "game ini"}!`);
}

function renderWishlistPage() {
    const container = document.getElementById("wishlist-grid");
    container.innerHTML = "";
    const wishlistGames = GAMES_DATA.filter(g => state.wishlist.includes(g.id));

    if (wishlistGames.length === 0) {
        container.innerHTML = "<p>Wishlist kamu masih kosong.</p>";
        return;
    }

    wishlistGames.forEach(game => {
        const comingSoon = isGameComingSoon(game);
        const card = document.createElement("div");
        card.className = `game-card ${comingSoon ? "is-coming-soon" : ""}`;
        card.innerHTML = `
            <img src="${game.cover}" class="card-img" alt="${game.title}">
            <div class="card-body">
                ${comingSoon ? `<span class="badge-coming-soon"><i class="fa-solid fa-clock"></i> Coming Soon (${formatReleaseDate(game.releaseDate)})</span>` : ""}
                <h3>${game.title}</h3>
                <button type="button" class="btn btn-primary btn-full" style="margin-top:10px" onclick="openGameDetail('${game.id}')">Lihat Game</button>
            </div>
        `;
        container.appendChild(card);
    });
}

function renderLibrary() {
    const container = document.getElementById("library-grid");
    container.innerHTML = "";
    const owned = GAMES_DATA.filter(g => state.ownedGames.includes(g.id) && !isGameComingSoon(g));

    if (owned.length === 0) {
        container.innerHTML = "<p>Saat ini belum ada game yang rilis di Beacon Games atau kamu belum memiliki game di library.</p>";
        return;
    }

    owned.forEach(game => {
        const card = document.createElement("div");
        card.className = "game-card";
        card.innerHTML = `
            <img src="${game.cover}" class="card-img" alt="${game.title}">
            <div class="card-body">
                <h3>${game.title}</h3>
                <button type="button" class="btn btn-primary btn-full" style="margin-top:10px" onclick="downloadGame('${game.id}')"><i class="fa-solid fa-play"></i> Mainkan</button>
            </div>
        `;
        container.appendChild(card);
    });
}

async function submitComment() {
    if (!state.currentUser) {
        showToast("Login ke Beacon Games Account untuk memberi komentar!");
        openAuthModal("Saat ini kamu harus login ke Beacon Games Account untuk menulis komentar atau laporan bug.");
        return;
    }

    const input = document.getElementById("comment-input");
    const type = document.getElementById("comment-type").value;
    const text = input.value.trim();

    if (!text) return;

    const gameId = state.selectedGameId;
    const newComment = {
        user: state.currentUser,
        uid: state.currentUid || null,
        type: type,
        text: text,
        date: new Date().toLocaleDateString("id-ID"),
        timestamp: Date.now()
    };

    try {
        await db.ref(`comments/${gameId}`).push(newComment);
        input.value = "";
        showToast("Ulasan/Laporan Bug terkirim!");
    } catch (err) {
        if (!state.comments[gameId]) state.comments[gameId] = [];
        state.comments[gameId].unshift(newComment);
        localStorage.setItem('beacon_comments', JSON.stringify(state.comments));
        input.value = "";
        renderComments(gameId);
        showToast("Ulasan tersimpan lokal (cek aturan Realtime Database).");
    }
}

function renderComments(gameId) {
    const container = document.getElementById("comments-container");
    const list = state.comments[gameId] || [];

    if (list.length === 0) {
        container.innerHTML = "<p style='color:var(--text-muted)'>Belum ada ulasan atau laporan bug.</p>";
        return;
    }

    container.innerHTML = list.map(c => `
        <div class="comment-item ${c.type === 'Bug' ? 'bug' : ''}">
            <div class="comment-header">
                <strong>${c.user} (${c.type})</strong>
                <span>${c.date}</span>
            </div>
            <div>${c.text}</div>
        </div>
    `).join('');
}

function checkAutoUpdateBackground() {
    if (state.autoUpdate) {
        setTimeout(() => {
            showToast("🔄 [Auto-Update] Memeriksa pembaruan game di latar belakang...");
        }, 4000);
    }
}

function closeModal(id) { document.getElementById(id).style.display = "none"; }

function showToast(msg) {
    const toast = document.getElementById("toast");
    toast.innerText = msg;
    toast.className = "toast show";
    setTimeout(() => { toast.className = toast.className.replace("show", ""); }, 3000);
}