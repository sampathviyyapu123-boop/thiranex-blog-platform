"""
Blog Platform with Comments — Backend API
Stack: Python 3 + Flask + MongoDB (PyMongo) + JWT auth

Scope: any logged-in user can write posts and comment — there are no
roles here, unlike a store's admin/user split. Editing or deleting a post
is restricted to its author; deleting a comment is allowed for either the
comment's author or the post's author (basic moderation).
"""

import os
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from bson.errors import InvalidId
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    get_jwt_identity,
    jwt_required,
)
from pymongo import MongoClient
from werkzeug.security import generate_password_hash, check_password_hash
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

app.config["JWT_SECRET_KEY"] = os.environ.get("JWT_SECRET_KEY", "dev-secret-change-me")
app.config["JWT_ACCESS_TOKEN_EXPIRES"] = timedelta(days=7)
jwt = JWTManager(app)

MONGO_URI = os.environ.get("MONGO_URI", "")
client = MongoClient(MONGO_URI) if MONGO_URI else None
db = client.get_default_database() if client else None


def get_db():
    if db is None:
        raise RuntimeError(
            "MONGO_URI is not set. Add it to your .env file (see .env.example) "
            "or your hosting provider's environment variables."
        )
    return db


def oid(id_str):
    try:
        return ObjectId(id_str)
    except (InvalidId, TypeError):
        return None


# =====================================================
# Serializers
# =====================================================
def serialize_post(p, database, include_content=True, current_user_id=None):
    data = {
        "id": str(p["_id"]),
        "title": p["title"],
        "author_id": p["author_id"],
        "author_name": p["author_name"],
        "created_at": p["created_at"].isoformat(),
        "updated_at": p["updated_at"].isoformat(),
        "comment_count": database.comments.count_documents({"post_id": str(p["_id"])}),
        "is_owner": current_user_id is not None and p["author_id"] == current_user_id,
    }
    if include_content:
        data["content"] = p["content"]
    else:
        data["excerpt"] = (p["content"][:220] + "…") if len(p["content"]) > 220 else p["content"]
    return data


def serialize_comment(c, current_user_id=None, post_author_id=None):
    return {
        "id": str(c["_id"]),
        "post_id": c["post_id"],
        "author_id": c["author_id"],
        "author_name": c["author_name"],
        "content": c["content"],
        "created_at": c["created_at"].isoformat(),
        "can_delete": current_user_id is not None
        and (c["author_id"] == current_user_id or post_author_id == current_user_id),
    }


def current_user_id_or_none():
    """Best-effort: returns the JWT identity if a valid token was sent, else None.
    Lets public routes (like viewing a post) still show 'is this my post/comment'."""
    try:
        from flask_jwt_extended import verify_jwt_in_request
        verify_jwt_in_request(optional=True)
        return get_jwt_identity()
    except Exception:
        return None


# =====================================================
# Health
# =====================================================
@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "online", "time": datetime.now(timezone.utc).isoformat()})


# =====================================================
# Auth
# =====================================================
@app.route("/api/auth/register", methods=["POST"])
def register():
    database = get_db()
    data = request.get_json(force=True)
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not name or not email or not password:
        return jsonify({"error": "name, email, and password are all required"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400
    if database.users.find_one({"email": email}):
        return jsonify({"error": "An account with that email already exists"}), 409

    user_doc = {
        "name": name,
        "email": email,
        "password_hash": generate_password_hash(password),
        "created_at": datetime.now(timezone.utc),
    }
    result = database.users.insert_one(user_doc)
    user_id = str(result.inserted_id)
    token = create_access_token(identity=user_id)
    return jsonify({"token": token, "user": {"id": user_id, "name": name, "email": email}}), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    database = get_db()
    data = request.get_json(force=True)
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    user = database.users.find_one({"email": email})
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Invalid email or password"}), 401

    user_id = str(user["_id"])
    token = create_access_token(identity=user_id)
    return jsonify(
        {"token": token, "user": {"id": user_id, "name": user["name"], "email": user["email"]}}
    )


@app.route("/api/auth/me", methods=["GET"])
@jwt_required()
def me():
    database = get_db()
    user = database.users.find_one({"_id": ObjectId(get_jwt_identity())})
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify({"id": str(user["_id"]), "name": user["name"], "email": user["email"]})


# =====================================================
# Posts — public reads, author-only writes
# =====================================================
@app.route("/api/posts", methods=["GET"])
def list_posts():
    database = get_db()
    query = {}
    q = request.args.get("q")
    if q:
        query["$or"] = [
            {"title": {"$regex": q, "$options": "i"}},
            {"content": {"$regex": q, "$options": "i"}},
        ]
    uid = current_user_id_or_none()
    posts = database.posts.find(query).sort("created_at", -1)
    return jsonify([serialize_post(p, database, include_content=False, current_user_id=uid) for p in posts])


@app.route("/api/posts/mine", methods=["GET"])
@jwt_required()
def my_posts():
    database = get_db()
    uid = get_jwt_identity()
    posts = database.posts.find({"author_id": uid}).sort("created_at", -1)
    return jsonify([serialize_post(p, database, include_content=False, current_user_id=uid) for p in posts])


@app.route("/api/posts/<post_id>", methods=["GET"])
def get_post(post_id):
    database = get_db()
    _id = oid(post_id)
    if not _id:
        return jsonify({"error": "Invalid post id"}), 400
    post = database.posts.find_one({"_id": _id})
    if not post:
        return jsonify({"error": "Post not found"}), 404

    uid = current_user_id_or_none()
    comments = database.comments.find({"post_id": post_id}).sort("created_at", 1)
    return jsonify(
        {
            "post": serialize_post(post, database, include_content=True, current_user_id=uid),
            "comments": [serialize_comment(c, uid, post["author_id"]) for c in comments],
        }
    )


@app.route("/api/posts", methods=["POST"])
@jwt_required()
def create_post():
    database = get_db()
    uid = get_jwt_identity()
    data = request.get_json(force=True)
    title = (data.get("title") or "").strip()
    content = (data.get("content") or "").strip()
    if not title or not content:
        return jsonify({"error": "title and content are required"}), 400

    user = database.users.find_one({"_id": oid(uid)})
    now = datetime.now(timezone.utc)
    post_doc = {
        "author_id": uid,
        "author_name": user["name"],
        "title": title,
        "content": content,
        "created_at": now,
        "updated_at": now,
    }
    result = database.posts.insert_one(post_doc)
    post_doc["_id"] = result.inserted_id
    return jsonify(serialize_post(post_doc, database, include_content=True, current_user_id=uid)), 201


@app.route("/api/posts/<post_id>", methods=["PUT"])
@jwt_required()
def update_post(post_id):
    database = get_db()
    uid = get_jwt_identity()
    _id = oid(post_id)
    if not _id:
        return jsonify({"error": "Invalid post id"}), 400

    post = database.posts.find_one({"_id": _id})
    if not post:
        return jsonify({"error": "Post not found"}), 404
    if post["author_id"] != uid:
        return jsonify({"error": "You can only edit your own posts"}), 403

    data = request.get_json(force=True)
    updates = {"updated_at": datetime.now(timezone.utc)}
    if "title" in data:
        updates["title"] = data["title"].strip()
    if "content" in data:
        updates["content"] = data["content"].strip()

    result = database.posts.find_one_and_update({"_id": _id}, {"$set": updates}, return_document=True)
    return jsonify(serialize_post(result, database, include_content=True, current_user_id=uid))


@app.route("/api/posts/<post_id>", methods=["DELETE"])
@jwt_required()
def delete_post(post_id):
    database = get_db()
    uid = get_jwt_identity()
    _id = oid(post_id)
    if not _id:
        return jsonify({"error": "Invalid post id"}), 400

    post = database.posts.find_one({"_id": _id})
    if not post:
        return jsonify({"error": "Post not found"}), 404
    if post["author_id"] != uid:
        return jsonify({"error": "You can only delete your own posts"}), 403

    database.posts.delete_one({"_id": _id})
    database.comments.delete_many({"post_id": post_id})  # cascade delete
    return jsonify({"message": "Post deleted"})


# =====================================================
# Comments
# =====================================================
@app.route("/api/posts/<post_id>/comments", methods=["POST"])
@jwt_required()
def add_comment(post_id):
    database = get_db()
    uid = get_jwt_identity()
    if not oid(post_id):
        return jsonify({"error": "Invalid post id"}), 400
    post = database.posts.find_one({"_id": oid(post_id)})
    if not post:
        return jsonify({"error": "Post not found"}), 404

    content = (request.get_json(force=True).get("content") or "").strip()
    if not content:
        return jsonify({"error": "Comment can't be empty"}), 400

    user = database.users.find_one({"_id": oid(uid)})
    comment_doc = {
        "post_id": post_id,
        "author_id": uid,
        "author_name": user["name"],
        "content": content,
        "created_at": datetime.now(timezone.utc),
    }
    result = database.comments.insert_one(comment_doc)
    comment_doc["_id"] = result.inserted_id
    return jsonify(serialize_comment(comment_doc, uid, post["author_id"])), 201


@app.route("/api/comments/<comment_id>", methods=["DELETE"])
@jwt_required()
def delete_comment(comment_id):
    database = get_db()
    uid = get_jwt_identity()
    _id = oid(comment_id)
    if not _id:
        return jsonify({"error": "Invalid comment id"}), 400

    comment = database.comments.find_one({"_id": _id})
    if not comment:
        return jsonify({"error": "Comment not found"}), 404

    post = database.posts.find_one({"_id": oid(comment["post_id"])})
    post_author_id = post["author_id"] if post else None

    if comment["author_id"] != uid and post_author_id != uid:
        return jsonify({"error": "Not authorized to delete this comment"}), 403

    database.comments.delete_one({"_id": _id})
    return jsonify({"message": "Comment deleted"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)
