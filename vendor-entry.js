// Pinned vendor bundle entry: PeerJS + noble post-quantum/curves.
// Built with esbuild (see package.json). Exposes window.Peer, window.NoblePQ, window.NobleCurves.
import Peer from 'peerjs';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { x25519 } from '@noble/curves/ed25519.js';
window.Peer = Peer;
window.NoblePQ = { ml_kem768, ml_dsa65 };
window.NobleCurves = { x25519 };
