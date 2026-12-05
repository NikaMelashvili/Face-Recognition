import os
import pickle
import time
from contextlib import contextmanager

import mysql.connector
from mysql.connector import pooling

DB_CONFIG = {
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "3306")),
    "user": os.getenv("DB_USER", "root"),
    "password": os.getenv("DB_PASSWORD", "123"),
    "database": os.getenv("DB_NAME", "main"),
}

_pool = None


def init_db(retries=60, delay=2):
    """Create the connection pool and make sure the schema exists. Retries
    so the backend container can start before MySQL is accepting
    connections."""
    global _pool
    last_error = None
    for _ in range(retries):
        try:
            _pool = pooling.MySQLConnectionPool(
                pool_name="faces", pool_size=int(os.getenv("DB_POOL_SIZE", "10")), **DB_CONFIG
            )
            break
        except mysql.connector.Error as e:
            last_error = e
            print(f"[db] waiting for database: {e}", flush=True)
            time.sleep(delay)
    else:
        raise RuntimeError(f"Could not connect to database: {last_error}")

    with cursor() as (db, cur):
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS faces (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255),
                image LONGBLOB,
                encoding BLOB,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_faces_name (name)
            )
            """
        )
        # Tables created by the original desktop app have no created_at.
        cur.execute(
            "SELECT COUNT(*) FROM information_schema.COLUMNS "
            "WHERE TABLE_SCHEMA = %s AND TABLE_NAME = 'faces' AND COLUMN_NAME = 'created_at'",
            (DB_CONFIG["database"],),
        )
        if cur.fetchone()[0] == 0:
            cur.execute(
                "ALTER TABLE faces ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP"
            )
        db.commit()


@contextmanager
def cursor():
    db = _pool.get_connection()
    cur = db.cursor()
    try:
        yield db, cur
    finally:
        cur.close()
        db.close()


def save_face_to_db(name, image, encoding):
    with cursor() as (db, cur):
        cur.execute(
            "INSERT INTO faces (name, image, encoding) VALUES (%s, %s, %s)",
            (name, image, pickle.dumps(encoding)),
        )
        db.commit()
        return cur.lastrowid


def load_faces_from_db():
    with cursor() as (_, cur):
        cur.execute("SELECT name, encoding FROM faces")
        rows = cur.fetchall()
    return [r[0] for r in rows], [pickle.loads(r[1]) for r in rows]


def check_name_exists_in_db(name):
    with cursor() as (_, cur):
        cur.execute("SELECT 1 FROM faces WHERE name = %s LIMIT 1", (name,))
        return cur.fetchone() is not None


def list_people():
    """All people grouped by name, each with the ids of their photos."""
    with cursor() as (_, cur):
        cur.execute("SELECT id, name, created_at FROM faces ORDER BY name, id")
        rows = cur.fetchall()

    people = {}
    for face_id, name, created_at in rows:
        person = people.setdefault(name, {"name": name, "faces": []})
        person["faces"].append(
            {"id": face_id, "created_at": created_at.isoformat() if created_at else None}
        )
    return list(people.values())


def get_face_image(face_id):
    with cursor() as (_, cur):
        cur.execute("SELECT image FROM faces WHERE id = %s", (face_id,))
        row = cur.fetchone()
    return row[0] if row else None


def delete_face(face_id):
    with cursor() as (db, cur):
        cur.execute("DELETE FROM faces WHERE id = %s", (face_id,))
        db.commit()
        return cur.rowcount


def delete_person(name):
    with cursor() as (db, cur):
        cur.execute("DELETE FROM faces WHERE name = %s", (name,))
        db.commit()
        return cur.rowcount


def rename_person(old_name, new_name):
    with cursor() as (db, cur):
        cur.execute("UPDATE faces SET name = %s WHERE name = %s", (new_name, old_name))
        db.commit()
        return cur.rowcount
