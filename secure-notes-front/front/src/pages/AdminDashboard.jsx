import { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';

function AdminDashboard() {
    const [users, setUsers] = useState([]);
    const [logs, setLogs] = useState([]);
    const [showLogs, setShowLogs] = useState(false);
    const navigate = useNavigate();

    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user'));

    // Bloquer les non-admins
    useEffect(() => {
        if (!user || user.role !== 'admin') {
            navigate('/dashboard');
        } else {
            fetchUsers();
        }
    }, []);

    const fetchUsers = async () => {
        try {
            const res = await axios.get('http://localhost:3000/api/admin/users', {
                headers: { Authorization: `Bearer ${token}` }
            });
            setUsers(res.data);
        } catch (err) {
            alert("Erreur lors de la récupération des utilisateurs.");
        }
    };

    const handleBan = async (userId) => {
        if (!confirm(`Supprimer l'utilisateur ${userId} ?`)) return;
        try {
            await axios.delete(`http://localhost:3000/api/admin/users/${userId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            fetchUsers();
        } catch (err) {
            alert(err.response?.data?.error || "Erreur lors de la suppression.");
        }
    };

    const handleShowLogs = async () => {
        try {
            const res = await axios.get('http://localhost:3000/api/admin/logs', {
                headers: { Authorization: `Bearer ${token}` }
            });
            setLogs(res.data.logs);
            setShowLogs(true);
        } catch (err) {
            alert("Erreur lors de la récupération des logs.");
        }
    };

    return (
        <div>
            <h2>Panneau d'Administration</h2>
            <button onClick={() => navigate('/dashboard')}>← Retour</button>
            <button onClick={handleShowLogs} style={{ marginLeft: '10px' }}>
                Voir l'historique
            </button>

            <h3>Liste des utilisateurs</h3>
            {users.map(u => (
                <div key={u.id} style={{ border: '1px solid gray', margin: '10px 0', padding: '10px' }}>
                    <strong>{u.email}</strong> — Rôle : {u.role}
                    {u.bio && <p>Bio : {u.bio}</p>}
                    {u.id !== user.id && (
                        <button
                            onClick={() => handleBan(u.id)}
                            style={{ color: 'red', marginTop: '5px' }}
                        >
                            Bannir
                        </button>
                    )}
                </div>
            ))}

            {showLogs && (
                <div style={{ marginTop: '20px' }}>
                    <h3>Historique des actions admin</h3>
                    {logs.length === 0
                        ? <p>Aucune action enregistrée.</p>
                        : logs.map((log, i) => <p key={i}>{log}</p>)
                    }
                </div>
            )}
        </div>
    );
}

export default AdminDashboard;