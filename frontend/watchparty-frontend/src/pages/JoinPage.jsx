import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../api/client';

export default function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    api.post('/rooms/join', { code })
      .then(({ data }) => navigate(`/rooms/${data.room._id}`, { replace: true }))
      .catch((err) => setError(err.response?.data?.error || 'Could not join room'));
  }, [code, navigate]);

  return (
    <p role="status">
      {error || 'Joining room…'} {error && <Link to="/">Back to rooms</Link>}
    </p>
  );
}
