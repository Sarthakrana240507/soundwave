# MongoDB Setup

Create a MongoDB Atlas cluster and put the connection string in `backend/.env` as `MONGODB_URI`.

Collections used by the backend:

- `users`
- `songs`
- `artists`
- `albums`
- `playlists`
- `histories`
- `downloads`
- `notifications`
- `analyticsevents`

Recommendations are generated from MongoDB data: liked songs, favorite genres, recent plays, and detailed listening history. The backend does not hardcode recommendation results.
