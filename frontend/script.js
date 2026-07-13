// =========================================================
// TODO: after you deploy the backend (see README), replace
// this with your real API URL, e.g. "https://your-app.onrender.com"
// =========================================================
const API_BASE_URL = "http://localhost:5000";

let token = localStorage.getItem("token");
let currentUser = null;
let currentPostId = null;

// ---------------------------------------------------------
// API helper
// ---------------------------------------------------------
async function api(path, options = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function readingTime(content) {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, 3000);
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------------------------------------------------------
// View switching
// ---------------------------------------------------------
function switchView(name) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
  document.querySelectorAll(".nav__link").forEach((b) => b.classList.remove("is-active"));

  if (name === "myPosts" && !token) {
    openModal("authModal");
    return;
  }

  const idMap = { feed: "viewFeed", post: "viewPost", myPosts: "viewMyPosts" };
  document.getElementById(idMap[name]).hidden = false;
  const navBtn = document.querySelector(`.nav__link[data-view="${name}"]`);
  if (navBtn) navBtn.classList.add("is-active");

  if (name === "feed") loadFeed();
  if (name === "myPosts") loadMyPosts();
}

document.querySelectorAll(".nav__link").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});
document.getElementById("logoBtn").addEventListener("click", () => switchView("feed"));
document.getElementById("backToFeedBtn").addEventListener("click", () => switchView("feed"));

// ---------------------------------------------------------
// Modals
// ---------------------------------------------------------
function openModal(id) {
  document.getElementById("modalBackdrop").hidden = false;
  document.getElementById(id).hidden = false;
}
function closeAllModals() {
  document.getElementById("modalBackdrop").hidden = true;
  document.querySelectorAll(".modal").forEach((m) => (m.hidden = true));
}
document.getElementById("modalBackdrop").addEventListener("click", closeAllModals);
document.querySelectorAll("[data-close-modal]").forEach((btn) => btn.addEventListener("click", closeAllModals));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAllModals(); });

// ---------------------------------------------------------
// Auth
// ---------------------------------------------------------
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const authTitle = document.getElementById("authTitle");
const accountBtn = document.getElementById("accountBtn");

document.getElementById("switchToRegister").addEventListener("click", () => {
  loginForm.hidden = true; registerForm.hidden = false;
  authTitle.textContent = "Create your account";
  document.getElementById("switchToRegisterWrap").hidden = true;
  document.getElementById("switchToLoginWrap").hidden = false;
});
document.getElementById("switchToLogin").addEventListener("click", () => {
  registerForm.hidden = true; loginForm.hidden = false;
  authTitle.textContent = "Log in";
  document.getElementById("switchToLoginWrap").hidden = true;
  document.getElementById("switchToRegisterWrap").hidden = false;
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("loginStatus");
  status.textContent = ""; status.className = "form__status";
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("loginEmail").value.trim(),
        password: document.getElementById("loginPassword").value,
      }),
    });
    onAuthSuccess(data);
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("registerStatus");
  status.textContent = ""; status.className = "form__status";
  try {
    const data = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("registerName").value.trim(),
        email: document.getElementById("registerEmail").value.trim(),
        password: document.getElementById("registerPassword").value,
      }),
    });
    onAuthSuccess(data);
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

function onAuthSuccess(data) {
  token = data.token;
  currentUser = data.user;
  localStorage.setItem("token", token);
  closeAllModals();
  updateAccountUI();
  showToast(`Welcome, ${currentUser.name}`);
  if (currentPostId) loadPostDetail(currentPostId); // refresh so comment form / owner actions appear
}

function updateAccountUI() {
  accountBtn.textContent = currentUser ? `Log out (${currentUser.name.split(" ")[0]})` : "Log in";
}

accountBtn.addEventListener("click", () => {
  if (currentUser) {
    localStorage.removeItem("token");
    token = null;
    currentUser = null;
    updateAccountUI();
    switchView("feed");
    showToast("Logged out");
  } else {
    authTitle.textContent = "Log in";
    loginForm.hidden = false; registerForm.hidden = true;
    document.getElementById("switchToRegisterWrap").hidden = false;
    document.getElementById("switchToLoginWrap").hidden = true;
    openModal("authModal");
  }
});
document.getElementById("commentLoginBtn").addEventListener("click", () => accountBtn.click());

// ---------------------------------------------------------
// Feed
// ---------------------------------------------------------
const searchInput = document.getElementById("searchInput");

async function loadFeed() {
  const list = document.getElementById("feedList");
  const params = new URLSearchParams();
  if (searchInput.value.trim()) params.set("q", searchInput.value.trim());

  try {
    const posts = await api(`/api/posts?${params.toString()}`);
    if (!posts.length) {
      list.innerHTML = `<p class="empty-note">No posts yet — be the first to write one.</p>`;
      return;
    }
    list.innerHTML = posts.map(renderPostPreview).join("");
    list.querySelectorAll(".post-preview").forEach((el) => {
      el.addEventListener("click", () => {
        currentPostId = el.dataset.id;
        switchView("post");
        loadPostDetail(currentPostId);
      });
    });
  } catch (err) {
    list.innerHTML = `<p class="error-note">Couldn't reach the API yet. Once your backend is deployed, posts will show up here.</p>`;
  }
}

function renderPostPreview(p) {
  return `
    <article class="post-preview" data-id="${p.id}">
      <p class="byline">By ${escapeHtml(p.author_name)}<span class="byline__dot"></span>${formatDate(p.created_at)}<span class="byline__dot"></span>${p.comment_count} comment${p.comment_count === 1 ? "" : "s"}</p>
      <h2 class="post-preview__title">${escapeHtml(p.title)}</h2>
      <p class="post-preview__excerpt">${escapeHtml(p.excerpt)}</p>
    </article>`;
}

searchInput.addEventListener("input", debounce(loadFeed, 350));

// ---------------------------------------------------------
// Post detail
// ---------------------------------------------------------
async function loadPostDetail(id) {
  const container = document.getElementById("postDetail");
  const commentsList = document.getElementById("commentsList");
  container.innerHTML = `<p class="loading-note">Loading post…</p>`;
  commentsList.innerHTML = "";

  try {
    const { post, comments } = await api(`/api/posts/${id}`);
    const minutes = readingTime(post.content);

    container.innerHTML = `
      <h1 class="post-detail__title">${escapeHtml(post.title)}</h1>
      <p class="byline post-detail__byline">By ${escapeHtml(post.author_name)}<span class="byline__dot"></span>${formatDate(post.created_at)}<span class="byline__dot"></span>${minutes} min read</p>
      <div class="post-detail__body">${escapeHtml(post.content)}</div>
      ${
        post.is_owner
          ? `<div class="post-detail__actions">
              <button type="button" data-edit-post>Edit</button>
              <button type="button" data-delete-post>Delete</button>
            </div>`
          : ""
      }
    `;
    if (post.is_owner) {
      container.querySelector("[data-edit-post]").addEventListener("click", () => openPostForm(post));
      container.querySelector("[data-delete-post]").addEventListener("click", () => deletePost(post.id));
    }

    document.getElementById("commentsTitle").textContent = `Comments (${comments.length})`;
    document.getElementById("commentForm").hidden = !token;
    document.getElementById("commentLoginNote").hidden = !!token;

    if (!comments.length) {
      commentsList.innerHTML = `<p class="empty-note">No comments yet.</p>`;
    } else {
      commentsList.innerHTML = comments.map(renderComment).join("");
      commentsList.querySelectorAll("[data-delete-comment]").forEach((btn) => {
        btn.addEventListener("click", () => deleteComment(btn.dataset.id));
      });
    }
  } catch (err) {
    container.innerHTML = `<p class="error-note">Couldn't load this post: ${escapeHtml(err.message)}</p>`;
  }
}

function renderComment(c) {
  return `
    <div class="comment" data-id="${c.id}">
      <div class="comment__header">
        <span class="comment__author">${escapeHtml(c.author_name)}</span>
        <span class="comment__date">${formatDate(c.created_at)}</span>
      </div>
      <p class="comment__content">${escapeHtml(c.content)}</p>
      ${c.can_delete ? `<button type="button" class="comment__delete" data-delete-comment data-id="${c.id}">Delete</button>` : ""}
    </div>`;
}

document.getElementById("commentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("commentInput");
  const content = input.value.trim();
  if (!content) return;
  try {
    await api(`/api/posts/${currentPostId}/comments`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
    input.value = "";
    loadPostDetail(currentPostId);
  } catch (err) {
    showToast("Couldn't post comment: " + err.message);
  }
});

async function deleteComment(id) {
  if (!confirm("Delete this comment?")) return;
  try {
    await api(`/api/comments/${id}`, { method: "DELETE" });
    loadPostDetail(currentPostId);
  } catch (err) {
    showToast("Couldn't delete comment: " + err.message);
  }
}

// ---------------------------------------------------------
// My posts
// ---------------------------------------------------------
async function loadMyPosts() {
  const list = document.getElementById("myPostsList");
  try {
    const posts = await api("/api/posts/mine");
    if (!posts.length) {
      list.innerHTML = `<p class="empty-note">You haven't published anything yet.</p>`;
      return;
    }
    list.innerHTML = posts
      .map(
        (p) => `
      <div class="my-post-row" data-id="${p.id}">
        <div>
          <p class="my-post-row__title">${escapeHtml(p.title)}</p>
          <p class="my-post-row__meta">${formatDate(p.created_at)} · ${p.comment_count} comment${p.comment_count === 1 ? "" : "s"}</p>
        </div>
        <div class="my-post-row__actions">
          <button type="button" data-view-post>View</button>
          <button type="button" data-edit>Edit</button>
          <button type="button" data-delete>Delete</button>
        </div>
      </div>`
      )
      .join("");

    list.querySelectorAll(".my-post-row").forEach((row) => {
      const id = row.dataset.id;
      const post = posts.find((p) => p.id === id);
      row.querySelector("[data-view-post]").addEventListener("click", () => {
        currentPostId = id;
        switchView("post");
        loadPostDetail(id);
      });
      row.querySelector("[data-edit]").addEventListener("click", async () => {
        const full = await api(`/api/posts/${id}`);
        openPostForm(full.post);
      });
      row.querySelector("[data-delete]").addEventListener("click", () => deletePost(id, true));
    });
  } catch (err) {
    list.innerHTML = `<p class="error-note">Couldn't load your posts: ${escapeHtml(err.message)}</p>`;
  }
}

async function deletePost(id, fromMyPosts) {
  if (!confirm("Delete this post? Its comments will be deleted too. This can't be undone.")) return;
  try {
    await api(`/api/posts/${id}`, { method: "DELETE" });
    showToast("Post deleted");
    if (fromMyPosts) {
      loadMyPosts();
    } else {
      switchView("feed");
    }
  } catch (err) {
    showToast("Couldn't delete post: " + err.message);
  }
}

// ---------------------------------------------------------
// Post editor (create + edit share one modal)
// ---------------------------------------------------------
const postForm = document.getElementById("postForm");
const postFormTitle = document.getElementById("postFormTitle");
const postFormSubmit = document.getElementById("postFormSubmit");

function openPostForm(post) {
  postForm.reset();
  document.getElementById("postFormStatus").textContent = "";
  if (post) {
    postFormTitle.textContent = "Edit post";
    postFormSubmit.textContent = "Save changes";
    document.getElementById("postId").value = post.id;
    document.getElementById("postTitle").value = post.title;
    document.getElementById("postContent").value = post.content;
  } else {
    postFormTitle.textContent = "New post";
    postFormSubmit.textContent = "Publish";
    document.getElementById("postId").value = "";
  }
  openModal("postFormModal");
}

document.getElementById("newPostBtn").addEventListener("click", () => {
  if (!token) {
    showToast("Log in to write a post");
    openModal("authModal");
    return;
  }
  openPostForm(null);
});

postForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("postFormStatus");
  status.textContent = ""; status.className = "form__status";

  const id = document.getElementById("postId").value;
  const payload = {
    title: document.getElementById("postTitle").value.trim(),
    content: document.getElementById("postContent").value.trim(),
  };

  try {
    let post;
    if (id) {
      post = await api(`/api/posts/${id}`, { method: "PUT", body: JSON.stringify(payload) });
    } else {
      post = await api("/api/posts", { method: "POST", body: JSON.stringify(payload) });
    }
    closeAllModals();
    showToast(id ? "Post updated" : "Post published");
    currentPostId = post.id;
    switchView("post");
    loadPostDetail(post.id);
  } catch (err) {
    status.textContent = err.message;
    status.className = "form__status form__status--err";
  }
});

// ---------------------------------------------------------
// Init
// ---------------------------------------------------------
(async function init() {
  loadFeed();
  if (token) {
    try {
      currentUser = await api("/api/auth/me");
      updateAccountUI();
    } catch (err) {
      localStorage.removeItem("token");
      token = null;
    }
  }
})();
