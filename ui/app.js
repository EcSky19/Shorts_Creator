const state = {
  videos: [],
  selectedVideoId: null,
  selectedVideoDetails: null,
  isLoadingLibrary: false,
  isLoadingDetails: false,
};

const endpoints = {
  listVideos: "/api/videos",
  getVideo: (videoId) => `/api/videos/${encodeURIComponent(videoId)}`,
  updateVideo: (videoId) => `/api/videos/${encodeURIComponent(videoId)}`,
  generateVideo: "/api/videos/generate",
};

const dom = {
  globalFeedback: document.getElementById("globalFeedback"),
  platformFilter: document.getElementById("platformFilter"),
  statusFilter: document.getElementById("statusFilter"),
  queryFilter: document.getElementById("queryFilter"),
  applyFiltersButton: document.getElementById("applyFiltersButton"),
  refreshButton: document.getElementById("refreshButton"),
  generationForm: document.getElementById("generationForm"),
  promptField: document.getElementById("promptField"),
  generationPlatformField: document.getElementById("generationPlatformField"),
  durationField: document.getElementById("durationField"),
  brandPresetField: document.getElementById("brandPresetField"),
  audienceField: document.getElementById("audienceField"),
  toneField: document.getElementById("toneField"),
  createGenerateButton: document.getElementById("createGenerateButton"),
  libraryCount: document.getElementById("libraryCount"),
  libraryLoading: document.getElementById("libraryLoading"),
  libraryError: document.getElementById("libraryError"),
  libraryGrid: document.getElementById("libraryGrid"),
  detailMeta: document.getElementById("detailMeta"),
  detailLoading: document.getElementById("detailLoading"),
  detailError: document.getElementById("detailError"),
  detailForm: document.getElementById("detailForm"),
  detailPlaceholder: document.getElementById("detailPlaceholder"),
  detailFeedback: document.getElementById("detailFeedback"),
  scriptField: document.getElementById("scriptField"),
  titleField: document.getElementById("titleField"),
  postCaptionField: document.getElementById("postCaptionField"),
  hashtagsField: document.getElementById("hashtagsField"),
  captionsField: document.getElementById("captionsField"),
  saveButton: document.getElementById("saveButton"),
  renderedOutputLink: document.getElementById("renderedOutputLink"),
  renderedOutputUnavailable: document.getElementById("renderedOutputUnavailable"),
  narrationScriptLink: document.getElementById("narrationScriptLink"),
  narrationScriptValue: document.getElementById("narrationScriptValue"),
  narrationScriptUnavailable: document.getElementById("narrationScriptUnavailable"),
};

function setFeedback(target, message, isError = false) {
  target.textContent = message || "";
  target.classList.toggle("error", Boolean(isError));
}

function clearFeedback() {
  setFeedback(dom.globalFeedback, "");
  setFeedback(dom.detailFeedback, "");
}

function buildQueryString() {
  const params = new URLSearchParams();
  if (dom.platformFilter.value) {
    params.set("platform", dom.platformFilter.value);
  }
  if (dom.statusFilter.value) {
    params.set("status", dom.statusFilter.value);
  }
  if (dom.queryFilter.value.trim()) {
    params.set("q", dom.queryFilter.value.trim());
  }
  const queryString = params.toString();
  return queryString ? `?${queryString}` : "";
}

function formatHashtags(value) {
  return value.join(", ");
}

function parseHashtags(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (item.startsWith("#") ? item : `#${item}`));
}

function normalizeDetail(raw) {
  return {
    id: raw.id,
    platform: raw.request.platform,
    status: raw.status,
    renderedVideoUri: typeof raw.renderedVideoUri === "string" && raw.renderedVideoUri.length > 0 ? raw.renderedVideoUri : null,
    narrationScriptUri:
      typeof raw.narrationScriptUri === "string" && raw.narrationScriptUri.length > 0 ? raw.narrationScriptUri : null,
    narrationScriptPath:
      typeof raw.narrationScriptPath === "string" && raw.narrationScriptPath.length > 0 ? raw.narrationScriptPath : null,
    scriptText: raw.scriptText,
    title: raw.title,
    postCaption: raw.postCaption,
    hashtags: raw.hashtags,
    captionText: raw.captionText,
    selectedVariantScore: raw.selectedEngagementVariant.score.scores.total,
  };
}

function renderRenderedOutput(video) {
  if (video.renderedVideoUri) {
    dom.renderedOutputLink.href = video.renderedVideoUri;
    dom.renderedOutputLink.textContent = video.renderedVideoUri;
    dom.renderedOutputLink.classList.remove("hidden");
    dom.renderedOutputUnavailable.classList.add("hidden");
    return;
  }

  dom.renderedOutputLink.href = "#";
  dom.renderedOutputLink.textContent = "";
  dom.renderedOutputLink.classList.add("hidden");
  dom.renderedOutputUnavailable.textContent =
    video.status === "failed" ? "Unavailable: generation failed." : "Unavailable: render output is not ready.";
  dom.renderedOutputUnavailable.classList.remove("hidden");
}

function renderNarrationArtifact(video) {
  const artifactLocation = video.narrationScriptPath || video.narrationScriptUri;
  if (video.narrationScriptUri) {
    dom.narrationScriptLink.href = video.narrationScriptUri;
    dom.narrationScriptLink.textContent = video.narrationScriptUri;
    dom.narrationScriptLink.classList.remove("hidden");
  } else {
    dom.narrationScriptLink.href = "#";
    dom.narrationScriptLink.textContent = "";
    dom.narrationScriptLink.classList.add("hidden");
  }

  if (artifactLocation) {
    dom.narrationScriptValue.value = artifactLocation;
    dom.narrationScriptValue.classList.remove("hidden");
    dom.narrationScriptUnavailable.classList.add("hidden");
    return;
  }

  dom.narrationScriptValue.value = "";
  dom.narrationScriptValue.classList.add("hidden");
  dom.narrationScriptUnavailable.textContent =
    video.status === "failed"
      ? "Unavailable: narration artifact is not created when generation fails."
      : "Unavailable: narration artifact is not ready.";
  dom.narrationScriptUnavailable.classList.remove("hidden");
}

function renderLibrary() {
  dom.libraryGrid.innerHTML = "";
  dom.libraryCount.textContent = `${state.videos.length} item${state.videos.length === 1 ? "" : "s"}`;

  if (!state.videos.length && !state.isLoadingLibrary) {
    dom.libraryGrid.innerHTML = '<p class="panel-state">No videos match your current filters.</p>';
    return;
  }

  state.videos.forEach((video) => {
    const id = video.id;
    const card = document.createElement("button");
    card.type = "button";
    card.className = `video-card ${state.selectedVideoId === id ? "active" : ""}`;
    card.setAttribute("role", "listitem");
    card.dataset.videoId = id;
    card.innerHTML = `
      <h3>${escapeHtml(video.title)}</h3>
      <p><span class="badge">${escapeHtml(video.platform)}</span></p>
      <p>Status: ${escapeHtml(video.status)}</p>
      <p>ID: ${escapeHtml(id)}</p>
    `;
    card.addEventListener("click", () => selectVideo(id));
    dom.libraryGrid.appendChild(card);
  });
}

function setLibraryState() {
  dom.libraryLoading.classList.toggle("hidden", !state.isLoadingLibrary);
}

function setDetailState() {
  dom.detailLoading.classList.toggle("hidden", !state.isLoadingDetails);
  const hasDetails = Boolean(state.selectedVideoDetails);
  dom.detailForm.classList.toggle("hidden", !hasDetails);
  dom.detailPlaceholder.classList.toggle("hidden", hasDetails || state.isLoadingDetails);
}

function populateDetailForm(video) {
  dom.detailMeta.textContent = `${video.platform} · ${video.status} · ${video.id} · score ${video.selectedVariantScore}`;
  renderRenderedOutput(video);
  renderNarrationArtifact(video);
  dom.scriptField.value = video.scriptText;
  dom.titleField.value = video.title;
  dom.postCaptionField.value = video.postCaption;
  dom.hashtagsField.value = formatHashtags(video.hashtags);
  dom.captionsField.value = video.captionText;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options,
  });

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`Expected JSON response from ${url}.`);
    }
  }

  if (!response.ok) {
    const message = payload?.error?.message || `Request failed: ${response.status} ${response.statusText}`;
    throw new Error(message);
  }

  return payload;
}

async function loadLibrary() {
  clearFeedback();
  state.isLoadingLibrary = true;
  dom.libraryError.classList.add("hidden");
  setLibraryState();

  try {
    const payload = await requestJson(`${endpoints.listVideos}${buildQueryString()}`);
    if (!Array.isArray(payload?.items)) {
      throw new Error("API did not return a valid video list.");
    }
    state.videos = payload.items;
    renderLibrary();

    if (!state.videos.some((item) => item.id === state.selectedVideoId)) {
      state.selectedVideoId = null;
      state.selectedVideoDetails = null;
      dom.detailMeta.textContent = "Select a video";
      setDetailState();
    }
  } catch (error) {
    state.videos = [];
    renderLibrary();
    dom.libraryError.textContent = error.message;
    dom.libraryError.classList.remove("hidden");
    setFeedback(dom.globalFeedback, "Could not load video library.", true);
  } finally {
    state.isLoadingLibrary = false;
    setLibraryState();
  }
}

async function selectVideo(videoId) {
  if (!videoId) {
    return;
  }

  clearFeedback();
  state.selectedVideoId = videoId;
  state.isLoadingDetails = true;
  state.selectedVideoDetails = null;
  dom.detailError.classList.add("hidden");
  renderLibrary();
  setDetailState();

  try {
    const payload = await requestJson(endpoints.getVideo(videoId));
    if (!payload?.video) {
      throw new Error("API did not return video details.");
    }
    state.selectedVideoDetails = normalizeDetail(payload.video);
    populateDetailForm(state.selectedVideoDetails);
    setFeedback(dom.detailFeedback, "Video loaded.");
  } catch (error) {
    dom.detailError.textContent = error.message;
    dom.detailError.classList.remove("hidden");
    setFeedback(dom.detailFeedback, "Could not load selected video.", true);
  } finally {
    state.isLoadingDetails = false;
    setDetailState();
  }
}

async function saveEdits(event) {
  event.preventDefault();

  if (!state.selectedVideoId) {
    setFeedback(dom.detailFeedback, "Select a video first.", true);
    return;
  }

  const payload = {
    scriptText: dom.scriptField.value.trim(),
    title: dom.titleField.value.trim(),
    postCaption: dom.postCaptionField.value.trim(),
    hashtags: parseHashtags(dom.hashtagsField.value),
    captionText: dom.captionsField.value.trim(),
  };

  dom.saveButton.disabled = true;
  setFeedback(dom.detailFeedback, "Saving edits...");

  try {
    const updated = await requestJson(endpoints.updateVideo(state.selectedVideoId), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    if (!updated?.video) {
      throw new Error("API did not return updated video details.");
    }
    state.selectedVideoDetails = normalizeDetail(updated.video);
    populateDetailForm(state.selectedVideoDetails);
    await loadLibrary();
    setFeedback(dom.detailFeedback, "Edits saved successfully.");
    setFeedback(dom.globalFeedback, "Video metadata updated.");
  } catch (error) {
    setFeedback(dom.detailFeedback, `Save failed: ${error.message}`, true);
  } finally {
    dom.saveButton.disabled = false;
  }
}

function buildGeneratePayload() {
  const durationSec = Number.parseInt(dom.durationField.value, 10);
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > 600) {
    throw new Error("Duration must be an integer between 1 and 600.");
  }

  return {
    request: {
      prompt: dom.promptField.value.trim(),
      platform: dom.generationPlatformField.value,
      durationSec,
      brandPresetId: dom.brandPresetField.value.trim(),
      audience: dom.audienceField.value.trim(),
      tone: dom.toneField.value,
      assets: [],
    },
  };
}

async function createAndGenerate(event) {
  event.preventDefault();
  clearFeedback();

  let payload;
  try {
    payload = buildGeneratePayload();
  } catch (error) {
    setFeedback(dom.globalFeedback, error.message, true);
    return;
  }

  dom.createGenerateButton.disabled = true;
  setFeedback(dom.globalFeedback, "Generating video...");

  try {
    const created = await requestJson(endpoints.generateVideo, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!created?.video?.id) {
      throw new Error("API did not return generated video details.");
    }
    await loadLibrary();
    await selectVideo(created.video.id);
    setFeedback(dom.globalFeedback, "Video generated and loaded.");
  } catch (error) {
    setFeedback(dom.globalFeedback, `Generation failed: ${error.message}`, true);
  } finally {
    dom.createGenerateButton.disabled = false;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function wireEvents() {
  dom.applyFiltersButton.addEventListener("click", loadLibrary);
  dom.refreshButton.addEventListener("click", loadLibrary);
  dom.generationForm.addEventListener("submit", createAndGenerate);
  dom.detailForm.addEventListener("submit", saveEdits);
  dom.queryFilter.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      loadLibrary();
    }
  });
}

wireEvents();
loadLibrary();
