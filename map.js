import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const CLOUDINARY_CLOUD_NAME = "vmntfsmv"; // <-- Paste your Cloudinary Cloud Name here
const CLOUDINARY_UPLOAD_PRESET = "biashelp_unsigned";

let map;
let layerGroup;
let allFeatures = [];
let pickedCoords = [];
let previewLayer;
let isPickingMode = false;

// Centered on BIAS Bhimtal campus (~29.3545° N, 79.5550° E)
const BIAS_CENTER = [29.3545, 79.5550];

async function uploadImageToCloudinary(file) {
  const MAX_MB = 8;
  if (file.size > MAX_MB * 1024 * 1024) {
    throw new Error(`Image must be under ${MAX_MB} MB.`);
  }

  // Downscale oversized phone photos in-browser before uploading (max 1600px)
  const compressedBlob = await resizeImageBeforeUpload(file, 1600, 0.85);

  const formData = new FormData();
  formData.append("file", compressedBlob, "upload.webp");
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: "POST", body: formData }
  );
  if (!res.ok) throw new Error("Image upload failed");
  const data = await res.json();
  return data.secure_url.replace("/upload/", "/upload/f_auto,q_auto,w_1000/");
}

function resizeImageBeforeUpload(file, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Compression failed"))),
        "image/webp",
        quality
      );
    };
    img.onerror = () => reject(new Error("Invalid image file"));
    img.src = url;
  });
}
export async function initMapApp({ mode, user, isAdmin = false }) {
  if (!map) {
    map = L.map("map").setView(BIAS_CENTER, 15);

    const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors"
    });
    const satellite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles &copy; Esri" }
    );

    osm.addTo(map);
    L.control.layers({ "Street Map": osm, "Satellite (Trails)": satellite }).addTo(map);

    layerGroup = L.layerGroup().addTo(map);
    previewLayer = L.layerGroup().addTo(map);

    setupMapClickPicker();
    setupModalControls(user);
    setupFilterChips();
  }

  if (isAdmin) {
    setupAdminQueue();
  }

  setTimeout(() => map.invalidateSize(), 150);
  await loadMapFeatures(mode);
}

async function loadMapFeatures(mode) {
  const featuresRef = collection(db, "map_features");
  const q =
    mode === "member"
      ? query(featuresRef, where("approved", "==", true))
      : query(featuresRef, where("approved", "==", true), where("isPublicTour", "==", true));

  const snapshot = await getDocs(q);
  allFeatures = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  renderFeatures("all");
}

function renderFeatures(filterCategory) {
  layerGroup.clearLayers();

  const filtered =
    filterCategory === "all"
      ? allFeatures
      : allFeatures.filter((item) => item.category === filterCategory);

  filtered.forEach((item) => {
    const popupHtml = buildPopupHTML(item);

    if (item.type === "trail" && Array.isArray(item.coordinates) && item.coordinates.length > 1) {
      const latLngs = item.coordinates.map((c) => [c.lat, c.lng]);
      const polyline = L.polyline(latLngs, {
        color: "#f97316",
        weight: 4,
        dashArray: "8, 6"
      }).bindPopup(popupHtml);

      const startMarker = L.circleMarker(latLngs[0], {
        radius: 6,
        color: "#f97316",
        fillOpacity: 1
      }).bindPopup(popupHtml);

      layerGroup.addLayer(polyline);
      layerGroup.addLayer(startMarker);
    } else if (item.coordinates && item.coordinates.length > 0) {
      const { lat, lng } = item.coordinates[0];
      const marker = L.marker([lat, lng]).bindPopup(popupHtml);
      layerGroup.addLayer(marker);
    }
  });
}

function buildPopupHTML(item) {
  const start = item.coordinates[0];
  const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${start.lat},${start.lng}`;
  const imgTag = item.photoUrl
    ? `<img src="${item.photoUrl}" alt="${item.title}" style="width:100%;border-radius:4px;margin:6px 0;max-height:140px;object-fit:cover;" />`
    : "";

  return `
    <div style="min-width:200px;max-width:240px;">
      <span style="font-size:11px;text-transform:uppercase;color:#2563eb;font-weight:700;">
        ${item.type === "trail" ? "TRAIL" : "SPOT"} · ${item.category}
      </span>
      <h4 style="margin:4px 0;color:#0d1117;">${item.title}</h4>
      ${imgTag}
      <p style="margin:4px 0 8px;font-size:13px;color:#374151;">${item.description}</p>
      <a href="${gmapsUrl}" target="_blank" rel="noopener"
         style="display:inline-block;background:#238636;color:#fff;padding:5px 10px;border-radius:5px;text-decoration:none;font-size:12px;">
        Directions (Google Maps)
      </a>
    </div>
  `;
}

function setupMapClickPicker() {
  map.on("click", (e) => {
    if (!isPickingMode) return;

    const subType = document.getElementById("sub-type").value;
    if (subType === "pin") {
      pickedCoords = [{ lat: e.latlng.lat, lng: e.latlng.lng }];
    } else {
      pickedCoords.push({ lat: e.latlng.lat, lng: e.latlng.lng });
    }

    drawPreviewPoints();
    document.getElementById("points-count").textContent = `${pickedCoords.length} point(s) selected`;

    if (subType === "pin") {
      isPickingMode = false;
      document.getElementById("submit-modal").classList.remove("hidden");
    }
  });
}

function drawPreviewPoints() {
  previewLayer.clearLayers();
  if (pickedCoords.length === 0) return;

  const latLngs = pickedCoords.map((c) => [c.lat, c.lng]);
  latLngs.forEach((pt) => L.circleMarker(pt, { radius: 6, color: "#3fb950" }).addTo(previewLayer));

  if (latLngs.length > 1) {
    L.polyline(latLngs, { color: "#3fb950", weight: 4 }).addTo(previewLayer);
  }
}

function setupModalControls(user) {
  const modal = document.getElementById("submit-modal");
  const fab = document.getElementById("fab-submit");

  fab.addEventListener("click", () => {
    modal.classList.remove("hidden");
  });

  document.getElementById("close-modal").addEventListener("click", () => {
    isPickingMode = false;
    modal.classList.add("hidden");
  });

  document.getElementById("btn-pick-map").addEventListener("click", () => {
    isPickingMode = true;
    modal.classList.add("hidden");
    const type = document.getElementById("sub-type").value;
    alert(
      type === "pin"
        ? "Click once on the map to place your pin."
        : "Click multiple points along the trail on the map, then click '+' again to finish."
    );
  });

  document.getElementById("btn-clear-points").addEventListener("click", () => {
    pickedCoords = [];
    previewLayer.clearLayers();
    document.getElementById("points-count").textContent = "0 points selected";
  });

  document.getElementById("submission-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!user) return alert("Login required.");
    if (pickedCoords.length === 0) return alert("Pick at least 1 point on the map first.");

    const type = document.getElementById("sub-type").value;
    if (type === "trail" && pickedCoords.length < 2) {
      return alert("A trail requires at least 2 points.");
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = "Uploading...";

    try {
      const fileInput = document.getElementById("sub-photo-file");
      let photoUrl = null;
      if (fileInput.files.length > 0) {
        photoUrl = await uploadImageToCloudinary(fileInput.files[0]);
      }

      await addDoc(collection(db, "map_features"), {
        type,
        category: document.getElementById("sub-category").value,
        title: document.getElementById("sub-title").value.trim(),
        description: document.getElementById("sub-desc").value.trim(),
        photoUrl,
        coordinates: pickedCoords,
        isPublicTour: document.getElementById("sub-public-tour").checked,
        approved: false,
        authorEmail: user.email.toLowerCase(),
        createdAt: serverTimestamp()
      });

      alert("Submitted for admin review.");
      e.target.reset();
      pickedCoords = [];
      previewLayer.clearLayers();
      document.getElementById("points-count").textContent = "0 points selected";
      modal.classList.add("hidden");
    } catch (err) {
      alert("Submission failed: " + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit pull request";
    }
  });
}

function setupAdminQueue() {
  const adminModal = document.getElementById("admin-modal");
  const listEl = document.getElementById("admin-queue-list");
  const queueBtn = document.getElementById("btn-admin-queue");

  queueBtn.classList.remove("hidden");

  queueBtn.addEventListener("click", async () => {
    adminModal.classList.remove("hidden");
    listEl.innerHTML = `<p class="muted">Loading pending items...</p>`;

    const q = query(collection(db, "map_features"), where("approved", "==", false));
    const snap = await getDocs(q);

    if (snap.empty) {
      listEl.innerHTML = `<p class="muted">No pending submissions.</p>`;
      return;
    }

    listEl.innerHTML = "";
    snap.forEach((docSnap) => {
      const item = docSnap.data();
      const card = document.createElement("div");
      card.style.cssText = "border:1px solid #30363d;border-radius:6px;padding:0.75rem;background:#0d1117;";
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;font-size:12px;color:#848d97;">
          <span>${item.type.toUpperCase()} · ${item.category}</span>
          <span>${item.authorEmail}</span>
        </div>
        <h4 style="margin:4px 0;">${item.title}</h4>
        <p style="font-size:13px;color:#e6edf3;margin-bottom:6px;">${item.description}</p>
        ${item.photoUrl ? `<img src="${item.photoUrl}" style="width:100%;max-height:150px;object-fit:cover;border-radius:4px;margin-bottom:8px;" />` : ""}
        <div style="display:flex;gap:0.5rem;">
          <button class="btn-sm btn-primary-sm approve-btn">Approve</button>
          <button class="btn-sm btn-secondary-sm reject-btn" style="color:#f85149;">Reject</button>
        </div>
      `;

      card.querySelector(".approve-btn").addEventListener("click", async () => {
        await updateDoc(doc(db, "map_features", docSnap.id), { approved: true });
        card.remove();
        await loadMapFeatures("member");
      });

      card.querySelector(".reject-btn").addEventListener("click", async () => {
        await deleteDoc(doc(db, "map_features", docSnap.id));
        card.remove();
      });

      listEl.appendChild(card);
    });
  });

  document.getElementById("close-admin-modal").addEventListener("click", () => {
    adminModal.classList.add("hidden");
  });
}

function setupFilterChips() {
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      renderFeatures(chip.dataset.filter);
    });
  });
}