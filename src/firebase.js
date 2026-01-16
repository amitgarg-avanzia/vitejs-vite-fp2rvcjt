import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyADAgSuRWdld_2i8IQf-57-CbwEMi56NKo',
  authDomain: 'trip-manager-app-49004.firebaseapp.com',
  projectId: 'trip-manager-app-49004',
  storageBucket: 'trip-manager-app-49004.firebasestorage.app',
  messagingSenderId: '547909023897',
  appId: '1:547909023897:web:10a37b343fd87751f52008',
  measurementId: 'G-VCGM7SX29X',
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
