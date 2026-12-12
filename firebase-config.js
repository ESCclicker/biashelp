import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const BIAS_DOMAIN = "birlainstitute.co.in"; // Update if BIAS uses a different email suffix

const firebaseConfig = {
  apiKey: "AIzaSyDvTSqx3o05d0SGuYPZxYNadQ9cfYGjX3s",
  authDomain: "bias-projects.firebaseapp.com",
  projectId: "bias-projects",
  storageBucket: "bias-projects.firebasestorage.app",
  messagingSenderId: "911297500163",
  appId: "1:911297500163:web:58feb0c717f188e93e2a36"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);