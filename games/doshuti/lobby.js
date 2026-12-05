import {
    startRound,
    renderRound,
    hideRound
} from "./round.js";

import {
    db,
    loginAnonymously
} from "../../js/firebase-config.js";

import {
    ref,
    set,
    get,
    onValue,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";


// ==================================
// ЭЛЕМЕНТЫ СТРАНИЦЫ
// ==================================

const nicknameInput = document.getElementById("nickname");
const codeInput = document.getElementById("room-code");

const createButton = document.getElementById("create-room");
const joinButton = document.getElementById("join-room");
const copyButton = document.getElementById("copy-invite");
const startButton = document.getElementById("start-game");

const entryPanel = document.getElementById("entry-panel");
const lobbyPanel = document.getElementById("lobby-panel");

const displayCode = document.getElementById("display-code");
const playerList = document.getElementById("player-list");
const playerCount = document.getElementById("player-count");

const waitingMessage = document.getElementById("waiting-message");
const status = document.getElementById("status");

let currentUser = null;
let currentRoom = null;
let unsubscribe = null;
let latestRoom = null;


// ==================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ==================================

function showStatus(message, isError = false) {
    status.textContent = message;
    status.style.color = isError ? "#ff8c8c" : "";
}

function setBusy(busy) {
    createButton.disabled = busy || !currentUser;
    joinButton.disabled = busy || !currentUser;
}

function getNickname() {
    return nicknameInput.value.trim();
}

function generateRoomCode() {
    const characters =
        "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    const random = crypto.getRandomValues(
        new Uint8Array(8)
    );

    return Array.from(
        random,
        number => characters[number % characters.length]
    ).join("");
}


// ==================================
// ПОДКЛЮЧЕНИЕ К FIREBASE
// ==================================

async function initialize() {

    try {

        currentUser = await loginAnonymously();

        const params = new URLSearchParams(
            window.location.search
        );

        const inviteCode = params.get("room");

        if (inviteCode) {

            const code = inviteCode
                .toUpperCase()
                .slice(0, 8);

            codeInput.value = code;

            // Если игрок уже находится в комнате,
            // восстанавливаем её после перезагрузки.

            if (/^[A-Z2-9]{8}$/.test(code)) {

                try {

                    const snapshot = await get(
                        ref(db, `rooms/${code}`)
                    );

                    const room = snapshot.val();

                    if (room?.players?.[currentUser.uid]) {

                        openLobby(code);

                        return;
                    }

                } catch (error) {

                    // Новый участник ещё не имеет
                    // доступа к данным комнаты.
                    // Он должен сначала присоединиться.

                    console.debug(
                        "Ожидаем подключения игрока."
                    );
                }
            }
        }

        setBusy(false);

        showStatus("Подключено к серверу.");

    } catch (error) {

        console.error(error);

        showStatus(
            "Не удалось подключиться: " +
            (error.code || error.message),
            true
        );
    }
}

// ==================================
// СОЗДАНИЕ КОМНАТЫ
// ==================================

async function createRoom() {
    const name = getNickname();

    if (!name || name.length > 24) {
        showStatus("Введи никнейм до 24 символов.", true);
        nicknameInput.focus();
        return;
    }

    setBusy(true);
    showStatus("Создаём комнату...");

    try {
        const code = generateRoomCode();
        const roomRef = ref(db, `rooms/${code}`);

        await set(roomRef, {
            hostId: currentUser.uid,
            status: "lobby",
            createdAt: serverTimestamp(),

            players: {
                [currentUser.uid]: {
                    name: name,
                    joinedAt: serverTimestamp()
                }
            }
        });

        openLobby(code);

    } catch (error) {
        console.error(error);

        showStatus(
            "Не удалось создать комнату: " +
            (error.code || error.message),
            true
        );

    } finally {
        setBusy(false);
    }
}


// ==================================
// ПОДКЛЮЧЕНИЕ К КОМНАТЕ
// ==================================

async function joinRoom() {
    const name = getNickname();

    const code = codeInput.value
        .trim()
        .toUpperCase();

    if (!name || name.length > 24) {
        showStatus("Введи никнейм до 24 символов.", true);
        nicknameInput.focus();
        return;
    }

    if (!/^[A-Z2-9]{8}$/.test(code)) {
        showStatus("Введи правильный код комнаты.", true);
        codeInput.focus();
        return;
    }

    setBusy(true);
    showStatus("Подключаемся к комнате...");

    try {
        const playerRef = ref(
            db,
            `rooms/${code}/players/${currentUser.uid}`
        );

        await set(playerRef, {
            name: name,
            joinedAt: serverTimestamp()
        });

        openLobby(code);

    } catch (error) {
        console.error(error);

        showStatus(
            "Комната недоступна. Проверь код и попробуй снова. " +
            (error.code || ""),
            true
        );

    } finally {
        setBusy(false);
    }
}


// ==================================
// ОТКРЫТИЕ ИГРОВОГО ЛОББИ
// ==================================

function openLobby(code) {
    currentRoom = code;

    entryPanel.hidden = true;
    lobbyPanel.hidden = false;

    displayCode.textContent = code;

    const url = new URL(window.location.href);

    url.searchParams.set("room", code);

    history.replaceState(null, "", url);

    if (unsubscribe) {
        unsubscribe();
    }

    const roomRef = ref(db, `rooms/${code}`);

    // Firebase автоматически обновляет список
    // при изменениях в комнате.

    unsubscribe = onValue(
        roomRef,

        snapshot => {
            const room = snapshot.val();

            if (!room) {
                showStatus("Комната недоступна.", true);
                return;
            }

            renderPlayers(room);
        },

        error => {
            console.error(error);

            showStatus(
                "Ошибка получения данных комнаты: " +
                (error.code || error.message),
                true
            );
        }
    );
}


// ==================================
// ОТОБРАЖЕНИЕ ИГРОКОВ
// ==================================


function renderPlayers(room) {

    latestRoom = room;

    // Если организатор запустил игру,
    // открываем раунд на всех устройствах.

    if (room.status === "writing") {

        renderRound(
            currentRoom,
            room,
            currentUser.uid
        );

        showStatus("Игра началась.");

        return;
    }

    hideRound();

    lobbyPanel.hidden = false;

    const players = Object.entries(
        room.players || {}
    );

    players.sort((a, b) => {
        return a[1].joinedAt - b[1].joinedAt;
    });

    playerList.replaceChildren();
    playerCount.textContent = players.length;

    players.forEach(([uid, player]) => {

        const item = document.createElement("li");

        let name = player.name;

        if (uid === room.hostId) {
            name += " — Организатор";
        }

        if (uid === currentUser.uid) {
            name += " (ты)";
        }

        item.textContent = name;

        playerList.appendChild(item);
    });

        const isHost =
            currentUser.uid === room.hostId;
    
        startButton.hidden = !isHost;
    
        startButton.disabled =
            !isHost ||
            players.length < 3 ||
            players.length > 8;
    
        if (players.length < 3) {
    
            waitingMessage.textContent =
                `Ожидаем игроков. Нужно ещё ${3 - players.length}.`;
    
        } else if (players.length > 8) {
    
            waitingMessage.textContent =
                "Максимальное количество игроков — 8.";
    
        } else if (isHost) {
    
            waitingMessage.textContent =
                "Всё готово. Можно начинать игру!";
    
        } else {
    
            waitingMessage.textContent =
                "Ожидаем, когда организатор начнёт игру.";
        }
    
        showStatus("Комната подключена.");
    }

    players.sort((a, b) => {
        return a[1].joinedAt - b[1].joinedAt;
    });

    playerList.replaceChildren();
    playerCount.textContent = players.length;

    players.forEach(([uid, player]) => {
        const item = document.createElement("li");

        let name = player.name;

        if (uid === room.hostId) {
            name += " — Организатор";
        }

        if (uid === currentUser.uid) {
            name += " (ты)";
        }

        item.textContent = name;

        playerList.appendChild(item);
    });

    const isHost = currentUser.uid === room.hostId;

    startButton.hidden = !isHost;

    // Пока игровая логика не подключена
    startButton.disabled = true;

    if (players.length < 3) {
        waitingMessage.textContent =
            "Пригласи друзей. Для игры нужно минимум 3 игрока.";
    } else {
        waitingMessage.textContent =
            "Игроки подключены. Запуск раундов пока в разработке.";
    }

    showStatus("Комната подключена.");
}


// ==================================
// ПРИГЛАШЕНИЕ ДРУЗЕЙ
// ==================================

async function copyInvite() {
    if (!currentRoom) return;

    const url = new URL(window.location.href);

    url.searchParams.set("room", currentRoom);

    try {
        await navigator.clipboard.writeText(url.href);

        showStatus("Ссылка скопирована!");

    } catch (error) {
        showStatus(
            "Скопируй ссылку из адресной строки браузера."
        );
    }
}


// ==================================
// СОБЫТИЯ
// ==================================

createButton.addEventListener("click", createRoom);
joinButton.addEventListener("click", joinRoom);
copyButton.addEventListener("click", copyInvite);


startButton.addEventListener("click", async () => {

    if (!currentRoom || !latestRoom || !currentUser) {
        return;
    }

    if (latestRoom.status !== "lobby") {
        return;
    }

    startButton.disabled = true;

    showStatus("Подготавливаем задания...");

    try {

        await startRound(
            currentRoom,
            latestRoom,
            currentUser.uid
        );

    } catch (error) {

        console.error(error);

        const count = Object.keys(
            latestRoom.players || {}
        ).length;

        startButton.disabled =
            latestRoom.status !== "lobby" ||
            currentUser.uid !== latestRoom.hostId ||
            count < 3 ||
            count > 8;

        showStatus(
            "Не удалось начать игру: " +
            (error.code || error.message),
            true
        );
    }
});

initialize();
