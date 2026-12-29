import { useEffect, useState } from 'react';
import { SERVER_URL } from './api/config';

// Shows a message if the server is slow to answer, e.g. after sleeping.
export default function WakeNotice() {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 2000);
    fetch(`${SERVER_URL}/health`)
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        setSlow(false);
      });
    return () => clearTimeout(timer);
  }, []);

  return slow ? <p role="status" className="wake">Waking the server, this can take a minute…</p> : null;
}
