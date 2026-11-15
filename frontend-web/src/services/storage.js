import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../config/firebase';

const safeName = (name) => name.toLowerCase().replace(/[^a-z0-9.]+/g, '-');

export async function uploadMedia(file, folder) {
    if (!file) return '';

    const path = `${folder}/${Date.now()}-${safeName(file.name)}`;
    const storageRef = ref(storage, path);
    const snapshot = await uploadBytes(storageRef, file, { contentType: file.type });
    return getDownloadURL(snapshot.ref);
}
