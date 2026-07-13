"""
Optional: run once to add a demo account with a couple of sample posts, so
the feed isn't empty the first time you open the site. Safe to skip —
the app works fine with zero posts, since anyone can write the first one.

Usage:
    python seed_data.py
"""

import os
from datetime import datetime, timezone

from pymongo import MongoClient
from werkzeug.security import generate_password_hash
from dotenv import load_dotenv

load_dotenv()

MONGO_URI = os.environ.get("MONGO_URI")
if not MONGO_URI:
    raise SystemExit("Set MONGO_URI in your .env file first (see .env.example).")

client = MongoClient(MONGO_URI)
db = client.get_default_database()

DEMO_EMAIL = "demo@example.com"
DEMO_PASSWORD = "demo1234"
DEMO_NAME = "Demo Writer"

user = db.users.find_one({"email": DEMO_EMAIL})
if not user:
    result = db.users.insert_one(
        {
            "name": DEMO_NAME,
            "email": DEMO_EMAIL,
            "password_hash": generate_password_hash(DEMO_PASSWORD),
            "created_at": datetime.now(timezone.utc),
        }
    )
    user_id = str(result.inserted_id)
    print(f"Created demo account: {DEMO_EMAIL} / {DEMO_PASSWORD}")
else:
    user_id = str(user["_id"])
    print("Demo account already exists, reusing it.")

POSTS = [
    {
        "title": "Why I started writing here",
        "content": (
            "I've kept notes in scattered documents for years, and none of them "
            "ever turned into anything I'd want to share. This is an attempt to "
            "fix that — short, regular posts instead of one perfect essay I "
            "never finish.\n\n"
            "The plan is simple: write something most weeks, keep it honest, "
            "and see what happens when other people can actually respond to it "
            "instead of it sitting in a drawer."
        ),
    },
    {
        "title": "A small note on building in public",
        "content": (
            "There's a particular kind of accountability that shows up the "
            "moment a comment section exists. It's easy to convince yourself "
            "a half-finished idea is fine when no one else can see it.\n\n"
            "Publishing changes that. Not because anyone is watching closely, "
            "but because you start writing as if they might."
        ),
    },
]

if db.posts.count_documents({"author_id": user_id}) == 0:
    now = datetime.now(timezone.utc)
    for p in POSTS:
        db.posts.insert_one(
            {
                "author_id": user_id,
                "author_name": DEMO_NAME,
                "title": p["title"],
                "content": p["content"],
                "created_at": now,
                "updated_at": now,
            }
        )
    print(f"Added {len(POSTS)} sample posts.")
else:
    print("Demo account already has posts, left untouched.")
