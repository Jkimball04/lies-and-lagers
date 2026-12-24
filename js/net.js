// How the host's laptop, the TV and the players' phones talk to each other.
//
// "peer" (normal): the host's browser signs its room code up with PeerJS, a free matchmaking service. Phones look the
//   code up there, then connect straight to the laptop. After that, the service isn't needed.
// "local" (testing): every page is a tab in the same browser, talking over a BroadcastChannel.
//
// The TV window always uses a BroadcastChannel, because it's on the host's own laptop.
//
// Both sides are given functions to call as things happen:
//   onStatus(status)          "online", "reconnecting", "waiting-for-code", "no-host" or "no-library"
//   onMessage(...)            the host gets (cid, message), where cid is the id of that phone's connection
//   onDisconnect(cid)         host only: a phone has gone
//   onOpen()                  phone only: through to the host (each time, so it can say hello again)

import { uid } from "./common.js";

const SILENCE = 13000; // the host says "ping" every 4 seconds; after this long with nothing, a phone assumes it's cut off

const peerIdFor = room => `lieslagers-${room.toLowerCase()}`;

export const hostNet = (room, mode, on) => (mode === "local" ? localHost(room, on) : peerHost(room, on));
export const clientNet = (room, mode, on) => (mode === "local" ? localClient(room, on) : peerClient(room, on));
export const tvChannel = room => new BroadcastChannel(`ll-tv-${room}`);

// ---------------------------------------------------------------- PeerJS: the host's side

function peerHost(room, { onMessage, onDisconnect, onStatus }) {
  const conns = new Map(); // connection id -> connection
  let peer = null;
  let timer = null;
  let closed = false;

  const later = (fn, ms) => {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(fn, ms);
  };

  function signUp() {
    if (!window.Peer) return onStatus("no-library");
    let trouble = "reconnecting";
    const me = peer = new window.Peer(peerIdFor(room), { debug: 1 });
    me.on("open", () => {
      trouble = "reconnecting";
      onStatus("online");
    });
    me.on("connection", conn => {
      const cid = conn.connectionId;
      const gone = () => { if (conns.delete(cid)) onDisconnect(cid); };
      conn.on("open", () => conns.set(cid, conn));
      conn.on("data", message => onMessage(cid, message));
      conn.on("close", gone);
      conn.on("error", gone);
    });
    // After this page reloads, the service can take a moment to let go of the room code.
    me.on("error", err => { if (err.type === "unavailable-id") trouble = "waiting-for-code"; });
    // Cut off from the service. Players who are in stay connected, so just sign up again to let new ones in.
    me.on("disconnected", () => {
      if (!closed) onStatus(trouble);
      later(() => me.reconnect(), 2000);
    });
    // PeerJS gives up for good if the very first sign-up fails. Start afresh.
    me.on("close", () => later(signUp, 3000));
  }

  signUp();
  return {
    send(cid, message) {
      const conn = conns.get(cid);
      if (conn?.open) conn.send(message);
    },
    drop(cid) {
      const conn = conns.get(cid);
      conns.delete(cid);
      conn?.close();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      peer?.destroy();
    },
  };
}

// ---------------------------------------------------------------- PeerJS: a phone's side

function peerClient(room, { onOpen, onMessage, onStatus }) {
  let peer = null;
  let conn = null;    // the connection to the host, or the latest try at one
  let timer = null;
  let delay = 1000;   // before the next try; it grows each time
  let lastHeard = 0;

  function retry() {
    clearTimeout(timer);
    timer = setTimeout(connect, delay);
    delay = Math.min(delay * 1.6, 8000);
  }

  function signUp() {
    if (!window.Peer) return onStatus("no-library");
    peer = new window.Peer({ debug: 1 });
    peer.on("open", connect);
    peer.on("error", err => {
      if (conn?.open) return; // we're through to the host already, so the service doesn't matter
      onStatus(err.type === "peer-unavailable" ? "no-host" : "reconnecting");
      retry();
    });
  }

  function connect() {
    if (conn?.open) return;
    if (!peer || peer.destroyed) return signUp();
    if (peer.disconnected) return peer.reconnect(); // calls connect() again once it's open
    if (!peer.open) return;                          // still signing up
    conn?.close();
    const mine = conn = peer.connect(peerIdFor(room), { reliable: true });
    const tooLong = setTimeout(() => lose(mine), 9000);
    mine.on("open", () => {
      clearTimeout(tooLong);
      delay = 1000;
      lastHeard = Date.now();
      onStatus("online");
      onOpen();
    });
    mine.on("data", message => {
      lastHeard = Date.now();
      onMessage(message);
    });
    mine.on("close", () => lose(mine));
    mine.on("error", () => lose(mine));
  }

  function lose(which) {
    if (which !== conn) return; // an old one that's already been replaced
    conn = null;
    which.close();
    onStatus("reconnecting");
    retry();
  }

  // A connection can die without either end being told, say while the phone is asleep.
  const checkUp = setInterval(() => { if (conn?.open && Date.now() - lastHeard > SILENCE) lose(conn); }, 3000);
  const wakeUp = () => {
    if (document.visibilityState !== "visible" || conn?.open) return;
    delay = 500;
    retry();
  };
  document.addEventListener("visibilitychange", wakeUp);

  signUp();
  return {
    // Returns false if there's no connection to send it on.
    send(message) {
      if (!conn?.open) return false;
      conn.send(message);
      return true;
    },
    close() {
      clearTimeout(timer);
      clearInterval(checkUp);
      document.removeEventListener("visibilitychange", wakeUp);
      conn = null;
      peer?.destroy();
    },
  };
}

// ---------------------------------------------------------------- Test mode: tabs in the same browser

function localHost(room, { onMessage, onDisconnect, onStatus }) {
  const channel = new BroadcastChannel(`ll-net-${room}`);
  const clients = new Set();
  channel.onmessage = ({ data }) => {
    if (data.k === "connect") {
      clients.add(data.cid);
      channel.postMessage({ k: "accept", to: data.cid });
    } else if (data.k === "msg" && clients.has(data.from)) {
      onMessage(data.from, data.msg);
    } else if (data.k === "bye" && clients.delete(data.cid)) {
      onDisconnect(data.cid);
    }
  };
  channel.postMessage({ k: "host-up" });
  setTimeout(() => onStatus("online"));
  return {
    send(cid, msg) { if (clients.has(cid)) channel.postMessage({ k: "msg", to: cid, msg }); },
    drop(cid) { if (clients.delete(cid)) channel.postMessage({ k: "dropped", to: cid }); },
    close() { channel.close(); },
  };
}

function localClient(room, { onOpen, onMessage, onStatus }) {
  const channel = new BroadcastChannel(`ll-net-${room}`);
  let cid = null;
  let open = false;
  let lastHeard = 0;

  function connect() {
    open = false;
    cid = uid();
    channel.postMessage({ k: "connect", cid });
  }

  channel.onmessage = ({ data }) => {
    if (data.k === "host-up") return connect();
    if (data.to !== cid) return;
    lastHeard = Date.now();
    if (data.k === "accept") {
      open = true;
      onStatus("online");
      onOpen();
    } else if (data.k === "dropped") {
      open = false;
    } else {
      onMessage(data.msg);
    }
  };

  const checkUp = setInterval(() => {
    if (open && Date.now() - lastHeard < SILENCE) return;
    onStatus(lastHeard ? "reconnecting" : "no-host");
    connect();
  }, 4000);
  const goodbye = () => channel.postMessage({ k: "bye", cid });
  addEventListener("pagehide", goodbye);

  connect();
  return {
    send(msg) {
      if (open) channel.postMessage({ k: "msg", from: cid, msg });
      return open;
    },
    close() {
      clearInterval(checkUp);
      removeEventListener("pagehide", goodbye);
      goodbye();
      channel.close();
    },
  };
}
