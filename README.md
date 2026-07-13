# Marginalia — Blog Platform with Comments

Full-stack blog built for the "Blog Platform with Comments" assignment.

- **Frontend:** vanilla HTML/CSS/JavaScript (no build step)
- **Backend:** Python + Flask (REST API)
- **Database:** MongoDB (Atlas free tier)
- **Auth:** JWT — any logged-in user can write posts and comment

### Scope decisions worth knowing
- **No roles.** Every logged-in user can publish. You can only edit or
  delete your *own* posts, though — enforced on the backend, not just
  hidden in the UI.
- **Comment moderation:** a comment can be deleted by whoever wrote it,
  *or* by the author of the post it's on — a small real-world touch
  (a blogger can remove a comment on their own post).
- **No rich text editor.** Post content is a plain textarea; line breaks
  are preserved when displayed. Adding Markdown support would be a
  reasonable next step if you want to extend this.
- Browsing posts and reading comments is public; logging in is only
  required to write a post or comment.

---

## 1. Set up MongoDB Atlas — free tier (5 min)

1. https://www.mongodb.com/cloud/atlas/register → free account.
2. Create a project → build a **free M0 cluster**.
3. **Database Access** → add a database user (username/password).
4. **Network Access** → add `0.0.0.0/0` (fine for a class project).
5. **Connect → Drivers** → copy the connection string, add a database name:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/blogplatform?retryWrites=true&w=majority`

## 2. Run it locally first (10 min)

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# edit .env: paste your MONGO_URI, set JWT_SECRET_KEY to any random string
python seed_data.py              # optional — adds a demo account + 2 sample posts
python app.py                    # starts the API on http://localhost:5000
```

In a second terminal:

```bash
cd frontend
python3 -m http.server 8000
```

Open http://localhost:8000. Register an account, publish a post, and try
commenting from a second account (or log out and back in as a different
user) to see the comment permissions in action. `API_BASE_URL` in
`frontend/script.js` is already set to `http://localhost:5000` for this.

## 3. Deploy the backend to Render (10 min)

1. Push the whole project to a GitHub repo.
2. https://render.com → **New → Web Service** → connect your repo.
3. Set:
   - **Root directory:** `backend`
   - **Build command:** `pip install -r requirements.txt`
   - **Start command:** `gunicorn app:app`
4. Add environment variables: `MONGO_URI`, `JWT_SECRET_KEY` (use a fresh
   random string, not your local dev one).
5. Deploy, then copy your live URL (e.g. `https://your-app.onrender.com`).

Free tier sleeps after inactivity — first request afterward can take
30–60 seconds.

## 4. Point the frontend at your live backend (2 min)

In `frontend/script.js`:

```js
const API_BASE_URL = "http://localhost:5000";
```

→

```js
const API_BASE_URL = "https://your-app.onrender.com";
```

## 5. Deploy the frontend to Netlify (5 min)

1. https://app.netlify.com/drop
2. Drag the `frontend` folder onto the page.
3. Netlify gives you a live URL immediately.

## 6. Submit

Test on the live URL before submitting: register, publish a post, add a
comment, and confirm editing/deleting only works on your own content.

---

## Project structure

```
blog-platform/
├── backend/
│   ├── app.py              # Flask app: auth, posts, comments
│   ├── seed_data.py         # optional demo account + sample posts
│   ├── requirements.txt
│   ├── .env.example
│   └── .gitignore
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── script.js
└── README.md
```

## API reference

| Method | Route                          | Auth        | Description                          |
|--------|----------------------------------|:-----------:|-----------------------------------------|
| GET    | `/api/health`                    |             | Health check                            |
| POST   | `/api/auth/register`             |             | Create an account                       |
| POST   | `/api/auth/login`                |             | Log in, returns a JWT                   |
| GET    | `/api/auth/me`                   | ✓           | Current user info                       |
| GET    | `/api/posts`                     |             | List posts, newest first (`?q=` search) |
| GET    | `/api/posts/mine`                | ✓           | Your own posts                          |
| GET    | `/api/posts/<id>`                |             | Single post + its comments              |
| POST   | `/api/posts`                     | ✓           | Create a post                           |
| PUT    | `/api/posts/<id>`                | author only | Edit a post                             |
| DELETE | `/api/posts/<id>`                | author only | Delete a post (cascades to comments)    |
| POST   | `/api/posts/<id>/comments`       | ✓           | Add a comment                           |
| DELETE | `/api/comments/<id>`             | comment or post author | Delete a comment           |

Send the JWT as `Authorization: Bearer <token>` on protected routes.
