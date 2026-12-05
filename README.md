# Face Recognition + Hand Tracking

A web app for live face recognition and hand tracking. You manage the people it recognizes from the browser.

- **Live**: shows your webcam with names over recognized faces and hand skeletons drawn on top. Face recognition and hand tracking can each be toggled. A snapshot button saves the current frame as a new person.
- **People**: add people with any number of photos. Photos can come from file upload, drag & drop or the webcam. You can rename people, delete them, and add or remove single photos.
- **Bulk import**: drop a folder, with one subfolder per person (`Jane Doe/1.jpg`) or with files named after people (`jane_doe_1.jpg`). Check the names, then import everything in one go.
- **Recognize photo**: upload, drop or paste (⌘/Ctrl+V) a photo to see who is in it, with boxes and match percentages. A button saves an unknown face as a new person.

## Run with Docker

```bash
docker compose up -d --build
```

Open **http://localhost:8080**. The first build compiles dlib, which takes a few minutes; later builds are cached.

| Service    | Port on host | Purpose                                            |
|------------|--------------|----------------------------------------------------|
| `frontend` | 8080         | React app (nginx), proxies `/api` and `/ws` to the backend |
| `backend`  | 3200         | Flask API + live-video websocket                    |
| `db`       | 3307         | MySQL 8 (data kept in the `db-data` volume)         |

To change ports, the DB password or the matching tolerance, copy `.env.example` to `.env` and edit it.

### Camera access

Docker containers can't open the host's webcam, least of all on macOS. So the **browser** captures the webcam. It sends frames to the backend over a websocket, and the backend replies with the faces and hand landmarks it found. The browser then draws the overlay.

Browsers only allow camera access on secure origins. `http://localhost:8080` counts as one. To use the app from another device, put it behind HTTPS (for example a reverse proxy with a certificate).

## How it works

```
browser (React)  ──HTTP /api──▶  nginx  ──▶  Flask (gunicorn)  ──▶  MySQL
   webcam frames ──WS /ws/live─▶                face_recognition (dlib) + MediaPipe Hands
```

- Uploaded photos are rotated to match their EXIF orientation (phone photos) and downscaled to at most 1024px. Each photo gets one face encoding. If a photo contains several faces, the largest one is used.
- A person can have several photos, which makes recognition more reliable.
- Known encodings are cached in memory. The cache is refreshed when you add, rename or delete through the app, so a running live session picks up changes immediately. If you edit the `faces` table directly in SQL, run `docker compose restart backend`.

## API

| Method | Path                         | Description |
|--------|------------------------------|-------------|
| GET    | `/api/people`                | People with their photo ids |
| POST   | `/api/people`                | Multipart: `name`, `images` (one or more), `append=true` to add to an existing person. Returns which photos were added or rejected. |
| PATCH  | `/api/people/<name>`         | JSON `{"name": "new name"}` |
| DELETE | `/api/people/<name>`         | Delete a person and all their photos |
| GET    | `/api/faces/<id>/image`      | Stored photo (`?size=256` for a thumbnail) |
| DELETE | `/api/faces/<id>`            | Delete one photo |
| POST   | `/api/recognize`             | Multipart: `image`, optional `hands=false`. Returns faces (name, distance, box) and hands. |
| WS     | `/ws/live`                   | Send JPEG frames (binary) and settings (`{"face": true, "hands": true}` as text). Each frame gets a JSON reply. |
| POST   | `/add_face`                  | Original endpoint: JSON `{"name", "image": base64}` |
| POST   | `/recognize_image`           | Original endpoint: JSON `{"image": base64}` → `{"matches": [...]}` |

## Moving existing data into Docker

To copy the people from your old local MySQL into the container:

```bash
mysqldump -uroot -p123 main faces | docker compose exec -T db mysql -uroot -p123 main
docker compose restart backend   # adds the new created_at column and reloads faces
```

## Local development (without Docker)

Backend (Python 3.11, needs cmake and a C++ compiler for dlib, plus a MySQL server):

```bash
cd backend
pip install -r requirements.txt
DB_HOST=localhost DB_PASSWORD=123 python app.py      # http://localhost:3200
```

Frontend:

```bash
cd frontend
npm install
npm run dev                                          # http://localhost:5173, proxies to :3200
```

The database table is created automatically on startup:

```sql
CREATE TABLE IF NOT EXISTS faces (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255),
    image LONGBLOB,
    encoding BLOB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_faces_name (name)
);
```
