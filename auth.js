import { auth, db, BIAS_DOMAIN } from "./firebase-config.js";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initMapApp } from "./map.js";

const gateScreen = document.getElementById("gate-screen");
const appScreen = document.getElementById("app-screen");
const authAlert = document.getElementById("auth-alert");
const statusMsg = document.getElementById("auth-status");

function setError(message) {
  if (message) {
    statusMsg.textContent = message;
    authAlert.classList.remove("hidden");
  } else {
    statusMsg.textContent = "";
    authAlert.classList.add("hidden");
  }
}

getRedirectResult(auth).catch((err) => {
  if (err) setError(err.message);
});

async function startGoogleSignIn(provider) {
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/cancelled-popup-request") {
      setError("Popup blocked. Redirecting to Google...");
      await signInWithRedirect(auth, provider);
    } else {
      setError(err.message);
    }
  }
}

document.getElementById("btn-bias-login").addEventListener("click", async () => {
  setError("");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ hd: BIAS_DOMAIN });
  await startGoogleSignIn(provider);
});

document.getElementById("btn-alumni-login").addEventListener("click", async () => {
  setError("");
  const provider = new GoogleAuthProvider();
  await startGoogleSignIn(provider);
});

document.getElementById("btn-guest-tour").addEventListener("click", () => {
  setError("");
  sessionStorage.setItem("biashelp_guest", "true");
  enterApp({ mode: "guest", user: null, isAdmin: false });
});

document.getElementById("btn-login-upgrade").addEventListener("click", () => {
  sessionStorage.removeItem("biashelp_guest");
  appScreen.classList.add("hidden");
  gateScreen.classList.remove("hidden");
});

document.getElementById("btn-logout").addEventListener("click", async () => {
  sessionStorage.removeItem("biashelp_guest");
  if (auth.currentUser) await signOut(auth);
  location.reload();
});

onAuthStateChanged(auth, async (user) => {
  if (user) {
    const email = user.email.toLowerCase();
    const isBias = email.endsWith(`@${BIAS_DOMAIN}`);
    let isAlumni = false;

    if (!isBias) {
      const snap = await getDoc(doc(db, "alumni_allowlist", email));
      isAlumni = snap.exists();
    }

    if (isBias || isAlumni) {
      setError("");
      sessionStorage.removeItem("biashelp_guest");
      const adminSnap = await getDoc(doc(db, "admins", user.uid));
      enterApp({
        mode: "member",
        user,
        role: isBias ? "BIAS" : "Alumni",
        isAdmin: adminSnap.exists()
      });
    } else {
      await signOut(auth);
      setError(`Access denied. Use an @${BIAS_DOMAIN} account or an approved alumni email.`);
    }
  } else if (sessionStorage.getItem("biashelp_guest") === "true") {
    enterApp({ mode: "guest", user: null, isAdmin: false });
  }
});

function enterApp({ mode, user, role, isAdmin }) {
  gateScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");

  const badge = document.getElementById("access-badge");
  const guestBanner = document.getElementById("guest-banner");
  const fab = document.getElementById("fab-submit");
  const upgradeBtn = document.getElementById("btn-login-upgrade");

  if (mode === "member") {
    badge.textContent = role;
    badge.classList.add("member-pill");
    guestBanner.classList.add("hidden");
    fab.classList.remove("hidden");
    upgradeBtn.classList.add("hidden");
  } else {
    badge.textContent = "Public Tour";
    badge.classList.remove("member-pill");
    guestBanner.classList.remove("hidden");
    fab.classList.add("hidden");
    upgradeBtn.classList.remove("hidden");
  }

  initMapApp({ mode, user, isAdmin });
}