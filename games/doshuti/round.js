import { db } from "../../js/firebase-config.js";

import {
    ref,
    set,
    update,
    onValue,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";


// ==================================
// НАСТРОЙКИ
// ==================================

const ROUND_DURATION = 90;

let activeRound = null;
let timerInterval = null;
let unsubscribeAnswers = null;
let serverOffset = 0;


// ==================================
// ЭЛЕМЕНТЫ СТРАНИЦЫ
// ==================================

const roundPanel = document.getElementById("round-panel");
const lobbyPanel = document.getElementById("lobby-panel");

const roundNumber = document.getElementById("round-number");
const timer = document.getElementById("round-timer");
const progress = document.getElementById("timer-progress");

const promptOne = document.getElementById("prompt-one");
const promptTwo = document.getElementById("prompt-two");

const answerOne = document.getElementById("answer-one");
const answerTwo = document.getElementById("answer-two");

const submitButton = document.getElementById("submit-answers");
const message = document.getElementById("round-message");


// ==================================
// СЕРВЕРНОЕ ВРЕМЯ
// ==================================

onValue(ref(db, ".info/serverTimeOffset"), snapshot => {
    serverOffset = Number(snapshot.val()) || 0;
});

function serverNow() {
    return Date.now() + serverOffset;
}


// ==================================
// ПЕРЕМЕШИВАНИЕ МАССИВА
// ==================================

function shuffle(array) {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [result[i], result[j]] =
            [result[j], result[i]];
    }

    return result;
}


// ==================================
// ЗАПУСК ИГРЫ
// ==================================

export async function startRound(code, room, uid) {

    if (room.hostId !== uid) {
        throw new Error("Только организатор может начать игру.");
    }

    if (room.status !== "lobby") {
        throw new Error("Игра уже началась.");
    }

    const players = shuffle(
        Object.keys(room.players || {})
    );

    if (players.length < 3 || players.length > 8) {
        throw new Error("Для игры нужно от 3 до 8 игроков.");
    }

    const response = await fetch(
        new URL("./data/prompts.json", import.meta.url)
    );

    if (!response.ok) {
        throw new Error("Не удалось загрузить базу шуток.");
    }

    const allPrompts = await response.json();

    const uniquePrompts = [...new Set(allPrompts)];

    if (uniquePrompts.length < players.length) {
        throw new Error("Недостаточно заданий.");
    }

    const selected = shuffle(uniquePrompts)
        .slice(0, players.length);

    const prompts = {};
    const assignments = {};

    selected.forEach((text, index) => {
        prompts[`p${index}`] = text;
    });

    players.forEach((playerId, index) => {

        const previous =
            (index - 1 + players.length) % players.length;

        assignments[playerId] = {
            first: `p${index}`,
            second: `p${previous}`
        };
    });

    await update(ref(db, `rooms/${code}`), {
        status: "writing",

        game: {
            round: 1,
            duration: ROUND_DURATION,
            startedAt: serverTimestamp(),
            prompts: prompts,
            assignments: assignments
        }
    });
}


// ==================================
// ОТКРЫТИЕ РАУНДА
// ==================================

export function renderRound(code, room, uid) {

    lobbyPanel.hidden = true;
    roundPanel.hidden = false;

    const game = room.game;

    const assignment = game?.assignments?.[uid];

    if (!assignment) {
        submitButton.disabled = true;

        message.textContent =
            "Для тебя нет заданий в этом раунде.";

        return;
    }

    if (
        activeRound?.code === code &&
        activeRound?.uid === uid &&
        activeRound?.round === game.round
    ) {
        return;
    }

    clearInterval(timerInterval);

    if (unsubscribeAnswers) {
        unsubscribeAnswers();
    }

    activeRound = {
        code: code,
        uid: uid,
        round: game.round,
        startedAt: game.startedAt,
        duration: game.duration,
        submitted: false,
        ready: false,
        busy: false
    };

    const state = activeRound;

    roundNumber.textContent = `РАУНД ${game.round}`;

    promptOne.textContent =
        game.prompts[assignment.first];

    promptTwo.textContent =
        game.prompts[assignment.second];

    answerOne.value = "";
    answerTwo.value = "";

    message.textContent = "Загрузка заданий...";

    updateTimer();

    const answersRef = ref(
        db,
        `answers/${code}/${uid}`
    );

    unsubscribeAnswers = onValue(
        answersRef,

        snapshot => {

            if (activeRound !== state || state.busy) {
                return;
            }

            state.ready = true;
            state.submitted = snapshot.exists();

            if (state.submitted) {

                const answers = snapshot.val();

                answerOne.value = answers.first;
                answerTwo.value = answers.second;

                message.textContent =
                    "Ответы приняты. Ожидаем остальных игроков.";

            } else {
                message.textContent =
                    "Придумай два смешных ответа.";
            }

            updateTimer();
        },

        error => {
            if (activeRound !== state) return;

            state.ready = false;

            message.textContent =
                "Ошибка загрузки ответов: " + error.message;

            updateTimer();
        }
    );

    timerInterval = setInterval(updateTimer, 250);
}


// ==================================
// ТАЙМЕР
// ==================================

function getRemainingTime() {

    if (!activeRound) return 0;

    const endTime =
        activeRound.startedAt +
        activeRound.duration * 1000;

    return Math.max(0, endTime - serverNow());
}

function updateTimer() {

    if (!activeRound) return;

    const remaining = getRemainingTime();

    const seconds = Math.ceil(remaining / 1000);

    const minutesPart = String(
        Math.floor(seconds / 60)
    ).padStart(2, "0");

    const secondsPart = String(
        seconds % 60
    ).padStart(2, "0");

    timer.textContent =
        `${minutesPart}:${secondsPart}`;

    const percentage = Math.min(
        100,
        remaining / (activeRound.duration * 1000) * 100
    );

    progress.style.width = `${percentage}%`;

    timer.style.color =
        seconds <= 15 ? "#ff6565" : "";

    const locked =
        remaining <= 0 ||
        activeRound.submitted ||
        activeRound.busy ||
        !activeRound.ready;

    answerOne.disabled = locked;
    answerTwo.disabled = locked;

    submitButton.disabled =
        locked ||
        !answerOne.value.trim() ||
        !answerTwo.value.trim();

    if (remaining <= 0 && !activeRound.busy) {

        if (activeRound.submitted) {
            message.textContent =
                "Время вышло. Твои ответы сохранены.";
        } else {
            message.textContent =
                "Время вышло. Ответы не были отправлены.";
        }
    }
}


// ==================================
// ОТПРАВКА ОТВЕТОВ
// ==================================

async function submitAnswers() {

    const state = activeRound;

    if (
        !state ||
        !state.ready ||
        state.submitted ||
        state.busy ||
        getRemainingTime() <= 0
    ) {
        return;
    }

    const first = answerOne.value.trim();
    const second = answerTwo.value.trim();

    if (!first || !second) {
        message.textContent =
            "Ответь на оба задания.";
        return;
    }

    if (first.length > 240 || second.length > 240) {
        message.textContent =
            "Ответ должен содержать не более 240 символов.";
        return;
    }

    state.busy = true;

    message.textContent = "Отправляем ответы...";

    updateTimer();

    try {

        await set(
            ref(db, `answers/${state.code}/${state.uid}`),
            {
                first: first,
                second: second
            }
        );

        state.submitted = true;

        message.textContent =
            "Ответы приняты. Ожидаем остальных игроков.";

    } catch (error) {

        console.error(error);

        message.textContent =
            "Не удалось отправить ответы: " +
            (error.code || error.message);

    } finally {

        state.busy = false;

        updateTimer();
    }
}


// ==================================
// ЗАКРЫТИЕ РАУНДА
// ==================================

export function hideRound() {

    roundPanel.hidden = true;

    clearInterval(timerInterval);

    if (unsubscribeAnswers) {
        unsubscribeAnswers();
        unsubscribeAnswers = null;
    }

    activeRound = null;
}


// ==================================
// СОБЫТИЯ
// ==================================

submitButton.addEventListener(
    "click",
    submitAnswers
);

answerOne.addEventListener(
    "input",
    updateTimer
);

answerTwo.addEventListener(
    "input",
    updateTimer
);
