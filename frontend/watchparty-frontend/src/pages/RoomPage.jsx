import { useEffect, useState, useRef } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { socket } from '../socket';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useYouTubePlayer } from '../useYouTubePlayer';
import '../room.css';

export default function RoomPage() {
  const { id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [room, setRoom] = useState(state?.room);
  const [members, setMembers] = useState({ members: [], host: '' });

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [notice, setNotice] = useState('');
  const [isHost, setIsHost] = useState(false);
  const chatEndRef = useRef(null);
  // Latest playback state from the server, kept until the player is ready.
  const remoteRef = useRef(null);

  const applyRemote = () => {
    const player = playerRef.current;
    const target = remoteRef.current;
    if (!player || !target) return;
    const { PLAYING, PAUSED } = window.YT.PlayerState;
    const position = target.isPlaying
      ? target.position + (Date.now() - target.at) / 1000
      : target.position;
    const state = player.getPlayerState();

    if (!target.isPlaying && state !== PLAYING && state !== PAUSED) {
      // seekTo on an unstarted video would start it, so cue instead.
      player.cueVideoById(player.getVideoData().video_id, position);
      return;
    }
    if (Math.abs(player.getCurrentTime() - position) > 1) player.seekTo(position, true);
    if (target.isPlaying) player.playVideo();
    else player.pauseVideo();
  };

  const receive = ({ isPlaying, position }) => {
    remoteRef.current = { isPlaying, position, at: Date.now() };
    setIsPlaying(isPlaying);
    applyRemote();
  };

  // Only the host's player drives the room, including its native controls.
  const handleStateChange = (playerState) => {
    if (!isHost) return;
    const { PLAYING, PAUSED, ENDED } = window.YT.PlayerState;
    if (![PLAYING, PAUSED, ENDED].includes(playerState)) return;
    const playing = playerState === PLAYING;
    const position = playerRef.current.getCurrentTime();
    remoteRef.current = { isPlaying: playing, position, at: Date.now() };
    setIsPlaying(playing);
    socket.emit('playback_update', { playback: { isPlaying: playing, position } });
  };

  const { containerRef, playerRef } = useYouTubePlayer(videoUrl, {
    onReady: applyRemote,
    onStateChange: handleStateChange,
    onError: setNotice
  });
  
  // The player has no seek event, so the host checks for jumps once a second.
  // It also re-sends the position every 15 s so the resume point stays fresh.
  useEffect(() => {
    if (!isHost) return;
    let last = null;
    let ticks = 0;
    const timer = setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      const { PLAYING, PAUSED } = window.YT.PlayerState;
      const state = player.getPlayerState();
      if (state !== PLAYING && state !== PAUSED) return;

      const now = { at: Date.now(), position: player.getCurrentTime() };
      const expected = last
        ? last.position + (state === PLAYING ? (now.at - last.at) / 1000 : 0)
        : now.position;
      last = now;

      if (Math.abs(now.position - expected) > 1.5) {
        socket.emit('seek_update', { position: now.position });
      } else if (state === PLAYING && ++ticks % 15 === 0) {
        socket.emit('playback_update', { playback: { isPlaying: true, position: now.position } });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isHost, playerRef]);

  // Survives a refresh or a shared link, when there is no navigation state.
  useEffect(() => {
    api.get(`/rooms/${id}`)
      .then(({ data }) => setRoom(data.room))
      .catch((err) => setNotice(err.response?.data?.error || 'Could not load room'));
  }, [id]);

  useEffect(() => {
    if (!user) return navigate('/login');

    // Join on every connect, so a dropped connection rejoins the room.
    socket.on('connect', () => socket.emit('join_room', { roomId: id }));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') {
        logout();
        navigate('/login');
      }
    });
    socket.on('room_error', ({ error }) => setNotice(error));
    socket.on('chat_error', ({ error }) => setNotice(error));
    socket.connect();

    // Receive current room state on join
    socket.on('room_state', ({ videoUrl, playback, messages, isHost }) => {
      setIsHost(isHost);
      if (videoUrl) setVideoUrl(videoUrl);
      if (messages?.length) setMessages(messages);
      if (playback) receive(playback);
    });

    socket.on('members_update', setMembers);
    socket.on('reaction', ({ emoji, username }) => setNotice(`${username} reacted ${emoji}`));
    socket.on('host_assigned', ({ isHost = true }) => setIsHost(isHost));

    socket.on('chat_message', (msg) =>
      setMessages((prev) => [...prev, msg])
    );

    socket.on('playback_update', receive);

    socket.on('video_update', (url) => {
      remoteRef.current = { isPlaying: false, position: 0, at: Date.now() };
      setVideoUrl(url);
      setIsPlaying(false);
    });

    return () => {
      // Emit leave_room before disconnecting so backend resets if empty
      socket.emit('leave_room', { roomId: id });
      socket.off('connect');
      socket.off('connect_error');
      socket.off('room_error');
      socket.off('chat_error');
      socket.off('room_state');
      socket.off('chat_message');
      socket.off('playback_update');
      socket.off('video_update');
      socket.off('host_assigned');
      socket.off('members_update');
      socket.off('reaction');
      socket.disconnect();
    };
  }, [id, user]);

  // Auto scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = (e) => {
    e.preventDefault();
    if (!input.trim()) return;
    socket.emit('chat_message', { message: { text: input } });
    setInput('');
  };

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    // The state-change handler reports the result to the room.
    if (isPlaying) player.pauseVideo();
    else player.playVideo();
  };

  const handleSetVideo = (e) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    const embedUrl = getEmbedUrl(urlInput.trim());
    if (!embedUrl) return; // never clear the room's video because of a typo
    // The server echoes video_update to everyone, including us, once accepted.
    socket.emit('video_update', { roomId: id, url: embedUrl });
    setUrlInput('');
  };

 const handleLeave = () => {
    socket.emit('leave_room', { roomId: id });
    socket.disconnect();
    navigate('/');
  };

  const getEmbedUrl = (url) => {
    try {
      const u = new URL(url.trim());
      let videoId = '';
      if (u.hostname.includes('youtube.com')) {
        videoId = u.searchParams.get('v');
      } else if (u.hostname.includes('youtu.be')) {
        videoId = u.pathname.slice(1).split('?')[0];
      }
      if (!/^[\w-]{11}$/.test(videoId || '')) {
        alert('Invalid YouTube URL. Please paste a valid YouTube link.');
      return '';
      }
    return `https://www.youtube.com/embed/${videoId}`;
  } catch {
    alert('Invalid URL format. Please paste a valid YouTube link.');
    return '';
  }
};

  const formatTime = (iso) => {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="room-page" style={styles.page}>
      {/* Header */}
      <header className="room-header" style={styles.header}>
        <div style={styles.headerLeft}>
          <button onClick={handleLeave} style={styles.backBtn}>← Leave Room</button>
          <div>
            <h2 style={styles.roomName}>{room?.name || 'Watch Room'}</h2>
            <span style={styles.roomCode}>Code: {room?.code || '—'}</span>
          </div>
        </div>
        <div style={styles.headerRight}>
          {room?.code && (
            <button
              className="chip"
              onClick={() => navigator.clipboard
                .writeText(`${window.location.origin}/join/${room.code}`)
                .then(() => setNotice('Invite link copied'))
                .catch(() => setNotice('Could not copy the link'))}
            >
              Copy invite link
            </button>
          )}
          {isHost && <span style={styles.statusText}>👑 You are the host</span>}
          <span style={{
            ...styles.statusDot,
            background: isPlaying ? '#22c55e' : '#f59e0b'
          }} />
          <span style={styles.statusText}>
            {isPlaying ? '● Playing' : '⏸ Paused'}
          </span>
        </div>
      </header>

      {notice && <p role="alert" style={styles.notice}>{notice}</p>}

      <div className="room-body" style={styles.body}>
        {/* Left — Video */}
        <div className="room-video" style={styles.videoSection}>
          <form onSubmit={handleSetVideo} style={styles.urlForm}>
            <input
              style={styles.urlInput}
              aria-label="YouTube URL"
              placeholder="Paste a YouTube URL to watch together..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button type="submit" style={styles.urlBtn} disabled={!isHost}>Load</button>
          </form>

          <div style={styles.videoWrapper}>
            {videoUrl ? (
              <div ref={containerRef} className="player" style={styles.player} />
            ) : (
              <div style={styles.videoPlaceholder}>
                <img src="/cinema.svg" alt="Friends watching a movie together" className="screen-art" />
                <p style={styles.placeholderText}>
                  Paste a YouTube link above to start watching together
                </p>
              </div>
            )}
          </div>

          <div style={styles.controls}>
            <button
              onClick={togglePlay}
              disabled={!videoUrl || !isHost}
              style={{
                ...styles.playBtn,
                background: !videoUrl || !isHost ? '#334155' : isPlaying ? '#dc2626' : '#16a34a',
                cursor: !videoUrl || !isHost ? 'not-allowed' : 'pointer'
              }}
            >
              {isPlaying ? '⏸ Pause for Everyone' : '▶ Play for Everyone'}
            </button>
          </div>
        </div>

        {/* Right — Chat */}
        <div className="room-chat" style={styles.chatSection}>
          <div style={styles.chatHeader}>
            <h3 style={styles.chatTitle}>💬 Live Chat</h3>
            <p style={styles.members}>
              {members.members.map((n) => (
                <button
                  key={n}
                  className="chip"
                  disabled={!isHost || n === user.username}
                  title={isHost && n !== user.username ? `Make ${n} the host` : undefined}
                  onClick={() => socket.emit('transfer_host', { username: n })}
                >
                  {n === members.host ? `👑 ${n}` : n}
                </button>
              ))}
            </p>
          </div>

          <div style={styles.messages}>
            {messages.length === 0 && (
              <p style={styles.noMessages}>No messages yet. Say hi! 👋</p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  ...styles.message,
                  flexDirection:
                    m.user.username === user.username ? 'row-reverse' : 'row'
                }}
              >
                <div style={{
                  ...styles.avatar,
                  background: m.user.avatarColor || '#2563eb'
                }}>
                  {m.user.username[0].toUpperCase()}
                </div>
                <div style={styles.msgContent}>
                  <div style={styles.msgMeta}>
                    <span style={styles.msgUser}>{m.user.username}</span>
                    <span style={styles.msgTime}>{formatTime(m.createdAt)}</span>
                  </div>
                  <div style={{
                    ...styles.msgBubble,
                    background:
                      m.user.username === user.username ? '#2563eb' : '#1e293b'
                  }}>
                    {m.text}
                  </div>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <div className="reactions">
            {['👍', '😂', '😮', '❤️'].map((emoji) => (
              <button key={emoji} className="chip" onClick={() => socket.emit('reaction', { emoji })}>
                {emoji}
              </button>
            ))}
            {!isHost && <button className="chip" onClick={applyRemote}>Tap to sync</button>}
          </div>

          <form onSubmit={sendMessage} style={styles.chatForm}>
            <input
              style={styles.chatInput}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Chat message"
              placeholder="Type a message..."
              maxLength={500}
            />
            <button type="submit" style={styles.sendBtn}>Send</button>
          </form>
        </div>
      </div>
    </div>
  );
}
const styles = {
  page: { minHeight: '100vh', background: '#0f172a', color: '#fff', display: 'flex', flexDirection: 'column' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #1e293b', background: '#0f172a' },
  headerLeft: { display: 'flex', alignItems: 'center', gap: '16px' },
  backBtn: { background: '#1e293b', border: 'none', color: '#94a3b8', padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  roomName: { margin: 0, fontSize: '18px', fontWeight: 'bold' },
  roomCode: { fontSize: '13px', color: '#64748b' },
  headerRight: { display: 'flex', alignItems: 'center', gap: '8px' },
  statusDot: { width: '10px', height: '10px', borderRadius: '50%', display: 'inline-block' },
  statusText: { fontSize: '14px', color: '#94a3b8' },
  notice: { margin: 0, padding: '8px 24px', background: '#7f1d1d', fontSize: '14px' },
  body: { display: 'flex', flex: 1, height: 'calc(100vh - 65px)' },
  videoSection: { flex: 1, display: 'flex', flexDirection: 'column', padding: '16px', gap: '12px' },
  urlForm: { display: 'flex', gap: '8px' },
  urlInput: { flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid #334155', background: '#1e293b', color: '#fff', fontSize: '14px' },
  urlBtn: { padding: '10px 20px', background: '#2563eb', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: 'bold', cursor: 'pointer' },
  videoWrapper: { flex: 1, background: '#000', borderRadius: '12px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '300px' },
  player: { width: '100%', height: '100%', minHeight: '400px' },
  videoPlaceholder: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '16px', padding: '40px' },
  placeholderText: { color: '#475569', textAlign: 'center', maxWidth: '300px' },
  controls: { display: 'flex', gap: '12px', justifyContent: 'center' },
  playBtn: { padding: '12px 28px', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: 'bold', cursor: 'pointer', fontSize: '15px', opacity: 1 },
  chatSection: { width: '320px', display: 'flex', flexDirection: 'column', borderLeft: '1px solid #1e293b', background: '#0f1a2b' },
  chatHeader: { padding: '14px 16px', borderBottom: '1px solid #1e293b' },
  chatTitle: { margin: 0, fontSize: '15px', color: '#e2e8f0' },
  members: { margin: '6px 0 0', fontSize: '12px', color: '#94a3b8' },
  messages: { flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' },
  noMessages: { color: '#475569', textAlign: 'center', marginTop: '40px', fontSize: '14px' },
  message: { display: 'flex', gap: '8px', alignItems: 'flex-start' },
  avatar: { width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '13px', flexShrink: 0 },
  msgContent: { display: 'flex', flexDirection: 'column', gap: '4px', maxWidth: '200px' },
  msgMeta: { display: 'flex', gap: '6px', alignItems: 'center' },
  msgUser: { fontSize: '12px', color: '#94a3b8', fontWeight: 'bold' },
  msgTime: { fontSize: '11px', color: '#475569' },
  msgBubble: { padding: '8px 12px', borderRadius: '10px', fontSize: '14px', lineHeight: '1.4', wordBreak: 'break-word' },
  chatForm: { display: 'flex', gap: '8px', padding: '12px', borderTop: '1px solid #1e293b' },
  chatInput: { flex: 1, padding: '10px 12px', borderRadius: '8px', border: '1px solid #334155', background: '#1e293b', color: '#fff', fontSize: '14px' },
  sendBtn: { padding: '10px 14px', background: '#2563eb', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: 'bold', cursor: 'pointer', fontSize: '13px' }
};
