import { initializeApp }
    from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import { getAuth, signInAnonymously }
    from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import { getDatabase }
    from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyBxWSd6aZThBHkLmWZWH-yD2VqivkfT-90",
    authDomain: "party-games-8831a.firebaseapp.com",
    databaseURL: "https://party-games-8831a-default-rtdb.europe-west1.firebasedatabase.app/",
    projectId: "party-games-8831a",
    storageBucket: "party-games-8831a.firebasestorage.app",
    messagingSenderId: "348369711091",
    appId: "1:348369711091:web:d58886ce03e86a3bb92c86"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getDatabase(app);

// Автоматическая авторизация без регистрации
export async function loginAnonymously() {
    await auth.authStateReady();

    if (auth.currentUser) {
        return auth.currentUser;
    }

    const result = await signInAnonymously(auth);

    return result.user;
}
