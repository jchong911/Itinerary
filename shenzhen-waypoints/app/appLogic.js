import { supabase } from "./lib/supabaseClient";
import { projectLatLng, extractBaiduCoords, extractGoogleCoords, isShortMapLink } from "./lib/geo";

export function initApp() {
  var CATEGORIES = [
    {id:"sight", label:"Sightseeing", letter:"SI"},
    {id:"food", label:"Food & Drink", letter:"FD"},
    {id:"shop", label:"Shopping", letter:"SH"},
    {id:"night", label:"Nightlife", letter:"NL"},
    {id:"cafe", label:"Café", letter:"CF"},
    {id:"other", label:"Other", letter:"OT"}
  ];
  var catById = {};
  CATEGORIES.forEach(function(c){ catById[c.id] = c; });

  var state = {
    places: [],
    activeCategories: new Set(CATEGORIES.map(function(c){return c.id;})),
    search: "",
    placingPin: false,
    editingId: null,
    detailId: null,
    modalCoords: null,
    modalShots: [],
    modalDist: []
  };

  /* ---------------- Supabase data layer ---------------- */
  function rowToPlace(row){
    return {
      id: row.id,
      name: row.name,
      nameZh: row.name_zh || "",
      category: row.category,
      baiduUrl: row.baidu_url,
      description: row.description || "",
      referencePoint: row.reference_point || "Luohu Checkpoint",
      distances: row.distances || [],
      screenshots: row.screenshots || [],
      x: row.x,
      y: row.y,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function placeToRow(p){
    return {
      name: p.name,
      name_zh: p.nameZh || "",
      category: p.category,
      baidu_url: p.baiduUrl,
      description: p.description || "",
      reference_point: p.referencePoint || "Luohu Checkpoint",
      distances: p.distances || [],
      screenshots: p.screenshots || []
    };
  }

  async function fetchPlaces(){
    var res = await supabase.from("places").select("*").order("created_at", { ascending: true });
    if (res.error) { showToast("Couldn't load places: " + res.error.message, "error"); return []; }
    return res.data.map(rowToPlace);
  }

  async function persistPosition(place){
    var res = await supabase.from("places").update({ x: place.x, y: place.y }).eq("id", place.id);
    if (res.error) showToast("Couldn't save the new pin position.", "error");
  }

  function randomId(){
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
  }

  function storagePathFromUrl(url){
    var marker = "/object/public/screenshots/";
    var idx = url.indexOf(marker);
    if (idx === -1) return null;
    return decodeURIComponent(url.slice(idx + marker.length));
  }

  async function uploadScreenshot(blob){
    var path = randomId() + ".jpg";
    var res = await supabase.storage.from("screenshots").upload(path, blob, { contentType: "image/jpeg" });
    if (res.error) throw res.error;
    var pub = supabase.storage.from("screenshots").getPublicUrl(path);
    return pub.data.publicUrl;
  }

  function showToast(msg, type){
    var el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = msg;
    document.getElementById("toastContainer").appendChild(el);
    setTimeout(function(){
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(function(){ el.remove(); }, 260);
    }, 2600);
  }

  /* ---------------- Category filter chips ---------------- */
  var filtersEl = document.getElementById("categoryFilters");
  CATEGORIES.forEach(function(cat){
    var chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.setAttribute("aria-pressed", "true");
    chip.innerHTML = '<span class="badge">' + cat.letter + '</span>' + cat.label;
    chip.addEventListener("click", function(){
      if(state.activeCategories.has(cat.id)){
        state.activeCategories.delete(cat.id);
        chip.setAttribute("aria-pressed", "false");
      } else {
        state.activeCategories.add(cat.id);
        chip.setAttribute("aria-pressed", "true");
      }
      render();
    });
    filtersEl.appendChild(chip);
  });

  document.getElementById("searchInput").addEventListener("input", function(e){
    state.search = e.target.value.trim().toLowerCase();
    render();
  });

  /* ---------------- Category <select> for modal ---------------- */
  var fCategory = document.getElementById("fCategory");
  CATEGORIES.forEach(function(cat){
    var opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.label;
    fCategory.appendChild(opt);
  });

  /* ---------------- Sidebar toggle (mobile) ---------------- */
  document.getElementById("listToggleBtn").addEventListener("click", function(){
    document.getElementById("sidebar").classList.toggle("open");
  });

  /* ---------------- Render ---------------- */
  function filteredPlaces(){
    return state.places.filter(function(p){
      if(!state.activeCategories.has(p.category)) return false;
      if(state.search){
        var hay = (p.name + " " + (p.nameZh||"")).toLowerCase();
        if(hay.indexOf(state.search) === -1) return false;
      }
      return true;
    });
  }

  function render(){
    renderPins();
    renderList();
    document.getElementById("emptyState").style.display = state.places.length === 0 ? "flex" : "none";
  }

  function renderPins(){
    var layer = document.getElementById("pinsLayer");
    layer.innerHTML = "";
    var visible = filteredPlaces();
    var visibleIds = new Set(visible.map(function(p){return p.id;}));
    state.places.forEach(function(p){
      var cat = catById[p.category] || catById.other;
      var pin = document.createElement("button");
      pin.type = "button";
      pin.className = "pin" + (visibleIds.has(p.id) ? "" : " dimmed") + (state.detailId === p.id ? " selected" : "");
      pin.style.left = p.x + "%";
      pin.style.top = p.y + "%";
      pin.setAttribute("aria-label", p.name);
      pin.innerHTML = "<span>" + cat.letter + "</span>";
      attachPinDrag(pin, p);
      layer.appendChild(pin);
    });
  }

  function renderList(){
    var list = document.getElementById("placeList");
    var visible = filteredPlaces();
    document.getElementById("sidebarCount").textContent =
      state.places.length === 0 ? "0 places" :
      (visible.length === state.places.length ? state.places.length + " place" + (state.places.length===1?"":"s")
        : visible.length + " of " + state.places.length + " places");

    list.innerHTML = "";
    if(state.places.length === 0){
      var li = document.createElement("li");
      li.className = "emptyList";
      li.textContent = "Nothing bookmarked yet. Add a place to see it here.";
      list.appendChild(li);
      return;
    }
    if(visible.length === 0){
      var li2 = document.createElement("li");
      li2.className = "emptyList";
      li2.textContent = "No places match your search or filters.";
      list.appendChild(li2);
      return;
    }
    visible.forEach(function(p){
      var cat = catById[p.category] || catById.other;
      var li = document.createElement("li");
      li.className = "placeCard" + (state.detailId === p.id ? " active" : "");
      var thumbHtml = p.screenshots && p.screenshots.length
        ? '<img class="thumb" src="' + p.screenshots[0] + '" alt="">'
        : '<div class="thumbFallback">' + cat.letter + '</div>';
      li.innerHTML = thumbHtml +
        '<div class="meta"><div class="name"></div><div class="sub"></div></div>';
      li.querySelector(".name").textContent = p.name;
      li.querySelector(".sub").textContent = cat.label + (p.distances && p.distances[0] ? " · " + p.distances[0].time : "");
      li.addEventListener("click", function(){
        openDetail(p.id);
        document.getElementById("sidebar").classList.remove("open");
      });
      list.appendChild(li);
    });
  }

  /* ---------------- Map: placing a new pin ---------------- */
  var mapContainer = document.getElementById("mapContainer");
  var mapCanvas = document.getElementById("mapCanvas");
  var placingBanner = document.getElementById("placingBanner");

  document.getElementById("addBtn").addEventListener("click", function(){
    openAddModal();
  });
  document.getElementById("cancelPlacingBtn").addEventListener("click", function(){
    stopPlacing();
    modalOverlay.classList.add("open");
  });

  function startPlacing(){
    state.placingPin = true;
    mapContainer.classList.add("placing");
    placingBanner.style.display = "flex";
  }
  function stopPlacing(){
    state.placingPin = false;
    mapContainer.classList.remove("placing");
    placingBanner.style.display = "none";
  }

  function clamp(v, min, max){ return Math.min(max, Math.max(min, v)); }

  /* ---------------- Zoom & pan ---------------- */
  var view = { zoom: 1, panX: 0, panY: 0 };
  var MIN_ZOOM = 1, MAX_ZOOM = 6;
  var zoomInBtn = document.getElementById("zoomInBtn");
  var zoomOutBtn = document.getElementById("zoomOutBtn");
  var zoomResetBtn = document.getElementById("zoomResetBtn");

  function clampPan(){
    var rect = mapContainer.getBoundingClientRect();
    var w = rect.width * view.zoom, h = rect.height * view.zoom;
    view.panX = clamp(view.panX, Math.min(0, rect.width - w), 0);
    view.panY = clamp(view.panY, Math.min(0, rect.height - h), 0);
  }

  function applyView(){
    clampPan();
    mapCanvas.style.transform = "translate(" + view.panX + "px," + view.panY + "px) scale(" + view.zoom + ")";
    mapContainer.classList.toggle("can-pan", view.zoom > MIN_ZOOM);
    zoomOutBtn.disabled = view.zoom <= MIN_ZOOM + 0.001;
    zoomInBtn.disabled = view.zoom >= MAX_ZOOM - 0.001;
    // keep pin markers a constant on-screen size regardless of map zoom
    document.getElementById("pinsLayer").style.setProperty("--pin-scale", 1 / view.zoom);
  }

  // Zooms so the point under (clientX, clientY) stays visually fixed.
  function zoomAt(clientX, clientY, factor){
    var rect = mapContainer.getBoundingClientRect();
    var mx = clientX - rect.left, my = clientY - rect.top;
    var newZoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if(newZoom === view.zoom) return;
    var ratio = newZoom / view.zoom;
    view.panX = mx - (mx - view.panX) * ratio;
    view.panY = my - (my - view.panY) * ratio;
    view.zoom = newZoom;
    applyView();
  }

  function screenToPercent(clientX, clientY){
    var rect = mapContainer.getBoundingClientRect();
    var cx = (clientX - rect.left - view.panX) / view.zoom;
    var cy = (clientY - rect.top - view.panY) / view.zoom;
    return { x: clamp((cx / rect.width) * 100, 2, 98), y: clamp((cy / rect.height) * 100, 2, 98) };
  }

  zoomInBtn.addEventListener("click", function(){
    var rect = mapContainer.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.5);
  });
  zoomOutBtn.addEventListener("click", function(){
    var rect = mapContainer.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / 1.5);
  });
  zoomResetBtn.addEventListener("click", function(){
    view.zoom = 1; view.panX = 0; view.panY = 0;
    applyView();
  });

  mapContainer.addEventListener("wheel", function(e){
    e.preventDefault();
    var factor = Math.exp(-e.deltaY * 0.0015);
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive: false });

  applyView();

  // Unified pointer handling for the map background: one pointer down+drag
  // pans (or, while placing a pin, a tap-without-drag places it); two
  // pointers down pinch-zooms. Pins themselves attach their own pointerdown
  // handler (attachPinDrag) and are excluded here via e.target.closest(".pin").
  var activePointers = new Map();
  var dragState = null;
  var lastPinchDist = null;

  function pointerPoints(){ return Array.from(activePointers.values()); }
  function pointersDistance(){
    var p = pointerPoints();
    return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  }
  function pointersMidpoint(){
    var p = pointerPoints();
    return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
  }

  mapContainer.addEventListener("pointerdown", function(e){
    if(e.target.closest(".pin") || e.target.closest("#zoomControls")) return;
    mapContainer.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if(activePointers.size === 2){
      dragState = null;
      lastPinchDist = null;
      mapContainer.classList.remove("panning");
    } else if(activePointers.size === 1){
      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX, startY: e.clientY,
        startPanX: view.panX, startPanY: view.panY,
        moved: false
      };
      mapContainer.classList.add("panning");
    }
  });

  mapContainer.addEventListener("pointermove", function(e){
    if(!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if(activePointers.size === 2){
      var dist = pointersDistance();
      var mid = pointersMidpoint();
      if(lastPinchDist){
        zoomAt(mid.x, mid.y, dist / lastPinchDist);
      }
      lastPinchDist = dist;
    } else if(activePointers.size === 1 && dragState && dragState.pointerId === e.pointerId){
      var dx = e.clientX - dragState.startX, dy = e.clientY - dragState.startY;
      if(Math.abs(dx) > 4 || Math.abs(dy) > 4) dragState.moved = true;
      view.panX = dragState.startPanX + dx;
      view.panY = dragState.startPanY + dy;
      applyView();
    }
  });

  function endPointer(e){
    if(!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    if(activePointers.size < 2) lastPinchDist = null;

    if(dragState && dragState.pointerId === e.pointerId){
      mapContainer.classList.remove("panning");
      if(!dragState.moved && state.placingPin){
        var pos = screenToPercent(e.clientX, e.clientY);
        stopPlacing();
        state.modalCoords = pos;
        setLocateStatus("Placed on the map ✓ — drag the pin after saving to fine-tune.", "located");
        clearLocateResults();
        modalOverlay.classList.add("open");
      }
      dragState = null;
    }
  }
  mapContainer.addEventListener("pointerup", endPointer);
  mapContainer.addEventListener("pointercancel", endPointer);

  document.addEventListener("keydown", function(e){
    if(e.key !== "Escape") return;
    if(state.placingPin){
      stopPlacing();
      modalOverlay.classList.add("open");
      return;
    }
    if(document.getElementById("lightbox").classList.contains("open")) closeLightbox();
    else if(document.getElementById("modalOverlay").classList.contains("open")) closeModal();
    else if(document.getElementById("confirmOverlay").classList.contains("open")) closeConfirm();
    else if(document.getElementById("detailPanel").classList.contains("open")) closeDetail();
  });

  /* ---------------- Pin dragging (reposition) ---------------- */
  function attachPinDrag(pinEl, place){
    var startX, startY, moved;
    pinEl.addEventListener("pointerdown", function(e){
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX; startY = e.clientY; moved = false;
      pinEl.setPointerCapture(e.pointerId);

      function onMove(ev){
        var dx = ev.clientX - startX, dy = ev.clientY - startY;
        if(Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if(moved){
          var pos = screenToPercent(ev.clientX, ev.clientY);
          pinEl.style.left = pos.x + "%";
          pinEl.style.top = pos.y + "%";
          place._pendingX = pos.x;
          place._pendingY = pos.y;
        }
      }
      function onUp(){
        pinEl.removeEventListener("pointermove", onMove);
        pinEl.removeEventListener("pointerup", onUp);
        if(moved){
          place.x = place._pendingX;
          place.y = place._pendingY;
          persistPosition(place);
        } else {
          openDetail(place.id);
        }
      }
      pinEl.addEventListener("pointermove", onMove);
      pinEl.addEventListener("pointerup", onUp);
    });
  }

  /* ---------------- Detail panel ---------------- */
  var detailPanel = document.getElementById("detailPanel");

  function openDetail(id){
    var p = state.places.find(function(x){return x.id === id;});
    if(!p) return;
    state.detailId = id;
    var cat = catById[p.category] || catById.other;

    document.getElementById("dName").textContent = p.name;
    document.getElementById("dNameZh").textContent = p.nameZh || "";
    document.getElementById("dCategory").textContent = cat.label;

    var shotsWrap = document.getElementById("dShotsWrap");
    if(p.screenshots && p.screenshots.length){
      var strip = document.createElement("div");
      strip.className = "shotStrip";
      p.screenshots.forEach(function(src){
        var img = document.createElement("img");
        img.src = src;
        img.alt = p.name;
        img.addEventListener("click", function(){ openLightbox(src); });
        strip.appendChild(img);
      });
      shotsWrap.innerHTML = "";
      shotsWrap.appendChild(strip);
    } else {
      shotsWrap.innerHTML = '<div class="noShots">No screenshots added yet.</div>';
    }

    document.getElementById("dDesc").textContent = p.description || "No description yet.";
    document.getElementById("dRef").textContent = "From " + (p.referencePoint || "Luohu Checkpoint");

    var distWrap = document.getElementById("dDistWrap");
    if(p.distances && p.distances.length){
      var table = document.createElement("table");
      table.className = "distTable";
      table.innerHTML = "<thead><tr><th>Mode</th><th>Time</th><th>Note</th></tr></thead>";
      var tbody = document.createElement("tbody");
      p.distances.forEach(function(d){
        var tr = document.createElement("tr");
        tr.innerHTML = "<td></td><td class='time mono'></td><td></td>";
        tr.children[0].textContent = d.mode || "—";
        tr.children[1].textContent = d.time || "—";
        tr.children[2].textContent = d.note || "";
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      distWrap.innerHTML = "";
      var wrapDiv = document.createElement("div");
      wrapDiv.className = "distTableWrap";
      wrapDiv.appendChild(table);
      distWrap.appendChild(wrapDiv);
    } else {
      distWrap.innerHTML = '<div class="noDist">No travel time options added yet.</div>';
    }

    document.getElementById("dBaiduLink").href = p.baiduUrl || "#";
    var linkHost = p.baiduUrl || "";
    document.getElementById("dBaiduLinkLabel").textContent =
      /google\.[a-z.]+\/maps|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(linkHost) ? "Open in Google Maps" :
      /baidu\.com/i.test(linkHost) ? "Open in Baidu Maps" : "Open map link";
    var createdStr = p.createdAt ? new Date(p.createdAt).toLocaleDateString() : "";
    var updatedStr = p.updatedAt && p.updatedAt !== p.createdAt ? " · edited " + new Date(p.updatedAt).toLocaleDateString() : "";
    document.getElementById("dMeta").textContent = (createdStr ? "Added " + createdStr : "") + updatedStr;

    detailPanel.classList.add("open");
    render();
  }

  function closeDetail(){
    state.detailId = null;
    detailPanel.classList.remove("open");
    render();
  }
  document.getElementById("closeDetailBtn").addEventListener("click", closeDetail);

  document.getElementById("editPlaceBtn").addEventListener("click", function(){
    var id = state.detailId;
    if(!id) return;
    closeDetail();
    openEditModal(id);
  });

  document.getElementById("deletePlaceBtn").addEventListener("click", function(){
    var id = state.detailId;
    if(!id) return;
    var p = state.places.find(function(x){return x.id===id;});
    openConfirm("Delete this place?", 'Remove "' + (p ? p.name : "") + '" and its screenshots. This cannot be undone.', async function(){
      var res = await supabase.from("places").delete().eq("id", id);
      if (res.error) { showToast("Couldn't delete: " + res.error.message, "error"); return; }
      if (p && p.screenshots && p.screenshots.length) {
        var paths = p.screenshots.map(storagePathFromUrl).filter(Boolean);
        if (paths.length) { try { await supabase.storage.from("screenshots").remove(paths); } catch(e) {} }
      }
      state.places = state.places.filter(function(x){return x.id !== id;});
      closeDetail();
      showToast("Place deleted.");
    });
  });

  /* ---------------- Lightbox ---------------- */
  var lightbox = document.getElementById("lightbox");
  function openLightbox(src){
    document.getElementById("lightboxImg").src = src;
    lightbox.classList.add("open");
  }
  function closeLightbox(){ lightbox.classList.remove("open"); }
  document.getElementById("closeLightboxBtn").addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", function(e){ if(e.target === lightbox) closeLightbox(); });

  /* ---------------- Add / Edit modal ---------------- */
  var modalOverlay = document.getElementById("modalOverlay");
  var saveModalBtn = document.getElementById("saveModalBtn");
  var locateStatusEl = document.getElementById("locateStatus");
  var locateResultsEl = document.getElementById("locateResults");

  function setLocateStatus(text, cls){
    locateStatusEl.textContent = text;
    locateStatusEl.className = cls || "";
  }
  function clearLocateResults(){
    locateResultsEl.innerHTML = "";
  }
  function applyLocatedCoords(lat, lng, label){
    state.modalCoords = projectLatLng(lat, lng);
    setLocateStatus("Located" + (label ? ": " + label : "") + " ✓ — drag the pin after saving to fine-tune.", "located");
    clearLocateResults();
  }

  async function tryLinkCoords(linkVal){
    var fromGoogle = extractGoogleCoords(linkVal);
    if(fromGoogle) return fromGoogle;

    var fromBaidu = extractBaiduCoords(linkVal);
    if(fromBaidu) return fromBaidu;

    if(isShortMapLink(linkVal)){
      setLocateStatus("Resolving link…", "busy");
      try {
        var res = await fetch("/api/resolve-link?url=" + encodeURIComponent(linkVal));
        var data = await res.json();
        if(data.finalUrl){
          return extractGoogleCoords(data.finalUrl) || extractBaiduCoords(data.finalUrl);
        }
      } catch(err){ /* fall through to address geocoding */ }
    }
    return null;
  }

  var locateBtn = document.getElementById("locateBtn");
  locateBtn.addEventListener("click", async function(){
    clearLocateResults();
    var linkVal = document.getElementById("fBaidu").value.trim();
    var queryVal = document.getElementById("fLocateQuery").value.trim();

    locateBtn.disabled = true;
    if(linkVal){
      var fromLink = await tryLinkCoords(linkVal);
      if(fromLink){
        applyLocatedCoords(fromLink.lat, fromLink.lng, "from your map link");
        locateBtn.disabled = false;
        return;
      }
    }
    locateBtn.disabled = false;

    if(!queryVal){
      setLocateStatus(
        linkVal
          ? "Couldn't read coordinates from that link — type an address above and try again, or place it on the map."
          : "Paste a Google or Baidu Maps link above, or type an address here, then click Locate.",
        "error"
      );
      return;
    }

    setLocateStatus("Searching…", "busy");
    locateBtn.disabled = true;
    try {
      var res = await fetch("/api/geocode?q=" + encodeURIComponent(queryVal));
      var data = await res.json();
      var results = data.results || [];
      if(results.length === 0){
        setLocateStatus("No matches found — try a different phrasing, or place it on the map.", "error");
      } else if(results.length === 1){
        applyLocatedCoords(results[0].lat, results[0].lng, results[0].label);
      } else {
        setLocateStatus("Multiple matches — pick one:", "");
        results.forEach(function(r){
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "locateResult";
          btn.textContent = r.label;
          btn.addEventListener("click", function(){
            applyLocatedCoords(r.lat, r.lng, r.label);
          });
          locateResultsEl.appendChild(btn);
        });
      }
    } catch(err){
      setLocateStatus("Couldn't reach the geocoding service — try again, or place it on the map.", "error");
    } finally {
      locateBtn.disabled = false;
    }
  });

  document.getElementById("pickOnMapBtn").addEventListener("click", function(){
    modalOverlay.classList.remove("open");
    startPlacing();
  });

  function openAddModal(){
    state.editingId = null;
    state.modalCoords = null;
    state.modalShots = [];
    state.modalDist = [{mode:"Metro", time:"", note:""}, {mode:"Taxi / Didi", time:"", note:""}];
    document.getElementById("modalTitle").textContent = "Add a place";
    document.getElementById("placeForm").reset();
    document.getElementById("fRef").value = "Luohu Checkpoint";
    document.getElementById("fCategory").value = "sight";
    setLocateStatus("Not placed yet — click Locate, or place it on the map.", "");
    clearLocateResults();
    renderDistRows();
    renderShotGrid();
    modalOverlay.classList.add("open");
    document.getElementById("fName").focus();
  }

  function openEditModal(id){
    var p = state.places.find(function(x){return x.id === id;});
    if(!p) return;
    state.editingId = id;
    state.modalCoords = {x:p.x, y:p.y};
    state.modalShots = (p.screenshots || []).slice();
    state.modalDist = (p.distances || []).map(function(d){return Object.assign({}, d);});
    if(state.modalDist.length === 0) state.modalDist.push({mode:"Metro", time:"", note:""});

    document.getElementById("modalTitle").textContent = "Edit place";
    document.getElementById("fName").value = p.name || "";
    document.getElementById("fNameZh").value = p.nameZh || "";
    document.getElementById("fCategory").value = p.category || "sight";
    document.getElementById("fRef").value = p.referencePoint || "Luohu Checkpoint";
    document.getElementById("fBaidu").value = p.baiduUrl || "";
    document.getElementById("fDesc").value = p.description || "";
    document.getElementById("fLocateQuery").value = "";
    setLocateStatus("Already placed on the map — drag the pin to fine-tune, or use Locate to move it.", "located");
    clearLocateResults();
    renderDistRows();
    renderShotGrid();
    modalOverlay.classList.add("open");
    document.getElementById("fName").focus();
  }

  function closeModal(){
    modalOverlay.classList.remove("open");
  }
  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  document.getElementById("cancelModalBtn").addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", function(e){ if(e.target === modalOverlay) closeModal(); });

  function renderDistRows(){
    var wrap = document.getElementById("distRows");
    wrap.innerHTML = "";
    state.modalDist.forEach(function(row, i){
      var div = document.createElement("div");
      div.className = "distRow";
      div.innerHTML =
        '<input type="text" list="modeOptions" placeholder="Mode (e.g. Metro)" class="modeInput">' +
        '<input type="text" placeholder="Time (e.g. 25 min)" class="timeInput">' +
        '<input type="text" placeholder="Note (optional)" class="noteInput">' +
        '<button type="button" class="iconBtn" aria-label="Remove option">✕</button>';
      var modeInput = div.querySelector(".modeInput");
      var timeInput = div.querySelector(".timeInput");
      var noteInput = div.querySelector(".noteInput");
      modeInput.value = row.mode || "";
      timeInput.value = row.time || "";
      noteInput.value = row.note || "";
      modeInput.addEventListener("input", function(){ row.mode = modeInput.value; });
      timeInput.addEventListener("input", function(){ row.time = timeInput.value; });
      noteInput.addEventListener("input", function(){ row.note = noteInput.value; });
      div.querySelector("button").addEventListener("click", function(){
        state.modalDist.splice(i, 1);
        renderDistRows();
      });
      wrap.appendChild(div);
    });
  }

  document.getElementById("addDistRowBtn").addEventListener("click", function(){
    state.modalDist.push({mode:"", time:"", note:""});
    renderDistRows();
  });

  function renderShotGrid(){
    var grid = document.getElementById("shotGrid");
    grid.innerHTML = "";
    state.modalShots.forEach(function(src, i){
      var div = document.createElement("div");
      div.className = "shotThumb";
      div.innerHTML = '<img src="' + src + '" alt=""><button type="button" aria-label="Remove screenshot">✕</button>';
      div.querySelector("button").addEventListener("click", function(){
        state.modalShots.splice(i, 1);
        renderShotGrid();
      });
      grid.appendChild(div);
    });
  }

  function resizeImageFile(file){
    return new Promise(function(resolve){
      var reader = new FileReader();
      reader.onload = function(){
        var img = new Image();
        img.onload = function(){
          var maxDim = 1100;
          var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          var w = Math.round(img.width * scale);
          var h = Math.round(img.height * scale);
          var canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob(function(blob){ resolve(blob); }, "image/jpeg", 0.75);
        };
        img.onerror = function(){ resolve(null); };
        img.src = reader.result;
      };
      reader.onerror = function(){ resolve(null); };
      reader.readAsDataURL(file);
    });
  }

  document.getElementById("fShots").addEventListener("change", function(e){
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = "";
    if(!files.length) return;
    var fileBtnLabel = document.querySelector('label[for="fShots"]');
    var originalLabel = fileBtnLabel.textContent;
    fileBtnLabel.textContent = "Uploading…";
    fileBtnLabel.style.pointerEvents = "none";
    Promise.all(files.map(function(file){
      return resizeImageFile(file).then(function(blob){
        if(!blob) return null;
        return uploadScreenshot(blob).catch(function(){
          showToast("Couldn't upload a screenshot.", "error");
          return null;
        });
      });
    })).then(function(urls){
      urls.forEach(function(u){ if(u) state.modalShots.push(u); });
      renderShotGrid();
      fileBtnLabel.textContent = originalLabel;
      fileBtnLabel.style.pointerEvents = "";
    });
  });

  saveModalBtn.addEventListener("click", async function(){
    var name = document.getElementById("fName").value.trim();
    var baidu = document.getElementById("fBaidu").value.trim();
    if(!name){ showToast("Give the place a name.", "error"); document.getElementById("fName").focus(); return; }
    if(!baidu){ showToast("Paste a Google Maps or Baidu Maps link.", "error"); document.getElementById("fBaidu").focus(); return; }
    if(!state.modalCoords){ showToast("Set the pin's location first — click Locate, or place it on the map.", "error"); return; }

    var cleanDist = state.modalDist.filter(function(d){ return (d.mode && d.mode.trim()) || (d.time && d.time.trim()); })
      .map(function(d){ return {mode:(d.mode||"").trim(), time:(d.time||"").trim(), note:(d.note||"").trim()}; });

    var fields = {
      name: name,
      nameZh: document.getElementById("fNameZh").value.trim(),
      category: document.getElementById("fCategory").value,
      referencePoint: document.getElementById("fRef").value.trim() || "Luohu Checkpoint",
      baiduUrl: baidu,
      description: document.getElementById("fDesc").value.trim(),
      distances: cleanDist,
      screenshots: state.modalShots.slice()
    };

    var originalLabel = saveModalBtn.textContent;
    saveModalBtn.disabled = true;
    saveModalBtn.textContent = "Saving…";

    try {
      if(state.editingId){
        var updateRes = await supabase.from("places").update(placeToRow(fields)).eq("id", state.editingId).select().single();
        if (updateRes.error) throw updateRes.error;
        var updated = rowToPlace(updateRes.data);
        var idx = state.places.findIndex(function(x){return x.id === state.editingId;});
        if (idx !== -1) state.places[idx] = updated;
        closeModal();
        render();
        openDetail(updated.id);
        showToast("Place updated.");
      } else {
        var newRow = Object.assign(placeToRow(fields), { x: state.modalCoords.x, y: state.modalCoords.y });
        var insertRes = await supabase.from("places").insert(newRow).select().single();
        if (insertRes.error) throw insertRes.error;
        var created = rowToPlace(insertRes.data);
        state.places.push(created);
        closeModal();
        render();
        openDetail(created.id);
        showToast("Place added.");
      }
    } catch (err) {
      showToast("Couldn't save: " + (err && err.message ? err.message : "unknown error"), "error");
    } finally {
      saveModalBtn.disabled = false;
      saveModalBtn.textContent = originalLabel;
    }
  });

  /* ---------------- Confirm dialog ---------------- */
  var confirmOverlay = document.getElementById("confirmOverlay");
  var confirmCallback = null;
  function openConfirm(title, message, onConfirm){
    document.getElementById("confirmTitle").textContent = title;
    document.getElementById("confirmMessage").textContent = message;
    confirmCallback = onConfirm;
    confirmOverlay.classList.add("open");
  }
  function closeConfirm(){
    confirmOverlay.classList.remove("open");
    confirmCallback = null;
  }
  document.getElementById("confirmCancelBtn").addEventListener("click", closeConfirm);
  document.getElementById("confirmOkBtn").addEventListener("click", function(){
    var cb = confirmCallback;
    closeConfirm();
    if(cb) cb();
  });
  confirmOverlay.addEventListener("click", function(e){ if(e.target === confirmOverlay) closeConfirm(); });

  /* ---------------- Export / Import ---------------- */
  document.getElementById("exportBtn").addEventListener("click", function(){
    if(state.places.length === 0){ showToast("Nothing to export yet."); return; }
    var json = JSON.stringify(state.places, null, 2);
    var d = new Date();
    var stamp = d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
    var filename = "shenzhen-waypoints-" + stamp + ".json";
    try {
      var blob = new Blob([json], {type:"application/json"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
      showToast("Backup downloaded.");
    } catch(e){
      showToast("Couldn't download the backup.", "error");
    }
  });

  document.getElementById("importBtn").addEventListener("click", function(){
    document.getElementById("importInput").click();
  });
  document.getElementById("importInput").addEventListener("change", function(e){
    var file = e.target.files && e.target.files[0];
    e.target.value = "";
    if(!file) return;
    var reader = new FileReader();
    reader.onload = function(){
      var parsed;
      try{ parsed = JSON.parse(reader.result); }
      catch(err){ showToast("That file isn't valid JSON.", "error"); return; }
      if(!Array.isArray(parsed) || !parsed.length){ showToast("That file doesn't look like a Waypoints backup.", "error"); return; }
      openConfirm(
        "Import places from this file?",
        "This adds " + parsed.length + " place(s) from the file to the shared list — it won't remove or overwrite what's already there.",
        async function(){
          var rows = parsed.map(function(p){
            var row = placeToRow(p);
            row.x = p.x; row.y = p.y;
            return row;
          });
          var res = await supabase.from("places").insert(rows).select();
          if (res.error) { showToast("Import failed: " + res.error.message, "error"); return; }
          res.data.forEach(function(row){ state.places.push(rowToPlace(row)); });
          render();
          showToast(res.data.length + " place(s) imported.");
        }
      );
    };
    reader.readAsText(file);
  });

  /* ---------------- Initial load ---------------- */
  var emptyState = document.getElementById("emptyState");
  var emptyTitle = emptyState.querySelector("h3");
  var emptyText = emptyState.querySelector("p");
  var defaultEmptyTitle = emptyTitle.textContent;
  var defaultEmptyText = emptyText.textContent;

  if (!supabase) {
    emptyTitle.textContent = "Not configured yet";
    emptyText.textContent = "Add your Supabase project URL and anon key to .env.local (see README), then restart the app.";
    render();
    showToast("Supabase isn't configured yet — see README.", "error");
  } else {
    emptyTitle.textContent = "Loading…";
    emptyText.textContent = "Fetching your places from Supabase.";
    render();
    fetchPlaces().then(function(places){
      state.places = places;
      emptyTitle.textContent = defaultEmptyTitle;
      emptyText.textContent = defaultEmptyText;
      render();
    });
  }
}
