// WebRTC DataChannel: direct transport between the 2 devices (P2P). Signaling (SDP, ICE) goes through the server.
// The content is still encrypted with an extra layer using a separate key (SecureLink), so even if the server tampers
// with the SDP exchange it only sees ciphertext.

export const p2pSupported = () => typeof globalThis.RTCPeerConnection === 'function';

export function startP2P({ iceServers, initiator, sendSignal, onOpen, onClose }) {
  const pc = new RTCPeerConnection({ iceServers });
  const pendingIce = [];
  let dc = null;
  let closed = false;
  let opened = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try { dc?.close(); } catch { /* ignore */ }
    try { pc.close(); } catch { /* ignore */ }
    if (opened) onClose();
  };

  const setup = (channel) => {
    dc = channel;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = 256 * 1024;
    dc.onopen = () => { opened = true; onOpen(dc); };
    dc.onclose = () => close();
  };

  pc.onicecandidate = (e) => {
    if (e.candidate) sendSignal({ k: 'ice', c: e.candidate.toJSON() });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close();
  };

  if (initiator) {
    setup(pc.createDataChannel('files', { ordered: true }));
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .then(() => sendSignal({ k: 'rtc-offer', sdp: pc.localDescription.toJSON() }))
      .catch(() => close());
  } else {
    pc.ondatachannel = (e) => setup(e.channel);
  }

  const flushIce = async () => {
    while (pendingIce.length) {
      try { await pc.addIceCandidate(pendingIce.shift()); } catch { /* bad candidate: ignore */ }
    }
  };

  return {
    async handle(sig) {
      if (closed) return;
      try {
        if (sig.k === 'rtc-offer' && !initiator) {
          await pc.setRemoteDescription(sig.sdp);
          await flushIce();
          await pc.setLocalDescription(await pc.createAnswer());
          sendSignal({ k: 'rtc-answer', sdp: pc.localDescription.toJSON() });
        } else if (sig.k === 'rtc-answer' && initiator) {
          await pc.setRemoteDescription(sig.sdp);
          await flushIce();
        } else if (sig.k === 'ice' && sig.c) {
          if (pc.remoteDescription) await pc.addIceCandidate(sig.c).catch(() => {});
          else pendingIce.push(sig.c);
        }
      } catch {
        close();
      }
    },
    close,
  };
}
