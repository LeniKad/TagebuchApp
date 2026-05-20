document.addEventListener('DOMContentLoaded', async () => {
    // 1. Initialize IndexedDB
    let db;
    const request = indexedDB.open('TagebuchDB', 1);

    request.onupgradeneeded = (e) => {
        db = e.target.result;
        if (!db.objectStoreNames.contains('entries')) {
            db.createObjectStore('entries', { keyPath: 'id' });
        }
    };

    request.onsuccess = async (e) => {
        db = e.target.result;
        await migrateLocalStorage();
        loadEntries();
    };

    request.onerror = (e) => {
        console.error("IndexedDB error:", e);
        alert("Fehler beim Öffnen der lokalen Datenbank.");
    };

    async function migrateLocalStorage() {
        const stored = localStorage.getItem('diary_entries');
        if (stored) {
            const entries = JSON.parse(stored);
            if (entries.length > 0) {
                for (const entry of entries) {
                    await saveEntryToDB(entry);
                }
                // Backup done, clean up localStorage so we don't migrate again
                localStorage.removeItem('diary_entries');
                console.log("Migrated from LocalStorage to IndexedDB.");
            }
        }
    }

    // DB Helpers
    function getEntriesFromDB() {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(['entries'], 'readonly');
            const store = transaction.objectStore('entries');
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    function saveEntryToDB(entry) {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(['entries'], 'readwrite');
            const store = transaction.objectStore('entries');
            const req = store.put(entry);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    function deleteEntryFromDB(id) {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(['entries'], 'readwrite');
            const store = transaction.objectStore('entries');
            const req = store.delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    // --- Core Logic ---
    const form = document.getElementById('diary-form');
    const entriesList = document.getElementById('entries-list');
    let editingEntryId = null;
    let sortOrder = 'newest'; // 'newest' or 'oldest'

    // Form elements
    const dateInput = document.getElementById('date');
    const timeInput = document.getElementById('time');
    const pauseSelect = document.getElementById('pause');
    const attachmentInput = document.getElementById('attachment');
    const attachmentPreview = document.getElementById('attachment-preview');
    let currentAttachment = null; // { name, type, data }

    // Set default date and time
    const now = new Date();
    dateInput.value = now.toISOString().split('T')[0];
    timeInput.value = now.toTimeString().slice(0, 5);

    pauseSelect.addEventListener('change', (e) => {
        if (e.target.value === '1. Pause') timeInput.value = '09:30';
        else if (e.target.value === '2. Pause') timeInput.value = '11:25';
    });

    // Sort Button
    const sortBtn = document.getElementById('sort-btn');
    sortBtn.addEventListener('click', () => {
        if (sortOrder === 'newest') {
            sortOrder = 'oldest';
            sortBtn.innerHTML = '⬆️ Älteste zuerst';
        } else {
            sortOrder = 'newest';
            sortBtn.innerHTML = '⬇️ Neueste zuerst';
        }
        loadEntries();
    });

    // File input handler
    attachmentInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                currentAttachment = {
                    name: file.name,
                    type: file.type,
                    data: event.target.result // Base64
                };
                renderAttachmentPreview();
            };
            reader.readAsDataURL(file);
        } else {
            currentAttachment = null;
            renderAttachmentPreview();
        }
    });

    function renderAttachmentPreview() {
        if (!currentAttachment) {
            attachmentPreview.innerHTML = '';
            return;
        }
        if (currentAttachment.type.startsWith('image/')) {
            attachmentPreview.innerHTML = `<img src="${currentAttachment.data}" alt="Vorschau"> <br><small>✅ ${currentAttachment.name}</small>`;
        } else if (currentAttachment.type === 'application/pdf') {
            attachmentPreview.innerHTML = `📄 ✅ ${currentAttachment.name} bereit zum Speichern`;
        } else {
            attachmentPreview.innerHTML = `📄 ✅ ${currentAttachment.name}`;
        }
    }

    // Submit handler
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const entry = {
            id: editingEntryId ? editingEntryId : Date.now().toString(),
            date: dateInput.value,
            pause: pauseSelect.value,
            time: timeInput.value,
            location: document.getElementById('location').value,
            involved: document.getElementById('involved').value,
            witnesses: document.getElementById('witnesses').value,
            description: document.getElementById('description').value,
            attachment: currentAttachment,
            timestamp: new Date().toISOString()
        };

        if (editingEntryId) {
            // Keep original timestamp
            const allEntries = await getEntriesFromDB();
            const existing = allEntries.find(e => e.id === editingEntryId);
            if (existing) entry.timestamp = existing.timestamp;
            await saveEntryToDB(entry);
            editingEntryId = null;
            form.querySelector('button[type="submit"]').textContent = 'Eintrag speichern';
        } else {
            await saveEntryToDB(entry);
        }
        
        form.reset();
        currentAttachment = null;
        renderAttachmentPreview();
        
        const resetNow = new Date();
        dateInput.value = resetNow.toISOString().split('T')[0];
        timeInput.value = resetNow.toTimeString().slice(0, 5);
        pauseSelect.value = 'keine';

        document.querySelector('.entries-section').scrollIntoView({ behavior: 'smooth' });
        loadEntries();
    });

    async function loadEntries() {
        const entries = await getEntriesFromDB();
        
        // Sorting logic by date AND time
        entries.sort((a, b) => {
            const dateA = new Date(`${a.date}T${a.time}`);
            const dateB = new Date(`${b.date}T${b.time}`);
            return sortOrder === 'newest' ? dateB - dateA : dateA - dateB;
        });

        entriesList.innerHTML = '';

        if (entries.length === 0) {
            entriesList.innerHTML = `
                <div class="empty-state">
                    Noch keine Einträge vorhanden. Dein erstes Erlebnis kannst du oben protokollieren.
                </div>
            `;
            return;
        }

        entries.forEach(entry => {
            const card = document.createElement('div');
            card.className = 'entry-card';

            const dateObj = new Date(entry.date);
            const dateString = dateObj.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

            let attachmentHTML = '';
            if (entry.attachment) {
                if (entry.attachment.type.startsWith('image/')) {
                    attachmentHTML = `<div class="entry-attachment"><img src="${entry.attachment.data}" alt="Beweisfoto"></div>`;
                } else if (entry.attachment.type === 'application/pdf') {
                    attachmentHTML = `<div class="entry-attachment"><a href="${entry.attachment.data}" download="${entry.attachment.name}">📄 ${entry.attachment.name} herunterladen</a></div>`;
                }
            }

            card.innerHTML = `
                <div class="entry-header">
                    <div>
                        <div class="entry-datetime">📅 ${dateString} um 🕒 ${entry.time} Uhr</div>
                        <div class="entry-location">📍 ${escapeHTML(entry.location)}</div>
                    </div>
                    <div class="entry-actions">
                        <button class="btn-edit" data-id="${entry.id}" title="Eintrag bearbeiten">✏️</button>
                        <button class="btn-delete" data-id="${entry.id}" title="Eintrag löschen">🗑️</button>
                    </div>
                </div>
                <div class="entry-meta">
                    ${entry.involved ? `<div class="meta-item"><span class="meta-label">Beteiligte:</span> ${escapeHTML(entry.involved)}</div>` : ''}
                    ${entry.witnesses ? `<div class="meta-item"><span class="meta-label">Zeugen:</span> ${escapeHTML(entry.witnesses)}</div>` : ''}
                </div>
                <div class="entry-description">${escapeHTML(entry.description)}</div>
                ${attachmentHTML}
            `;
            entriesList.appendChild(card);
        });

        // Delete handlers
        document.querySelectorAll('.btn-delete').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                if(confirm('Möchtest du diesen Eintrag wirklich löschen?')) {
                    const id = e.currentTarget.getAttribute('data-id');
                    await deleteEntryFromDB(id);
                    loadEntries();
                }
            });
        });

        // Edit handlers
        document.querySelectorAll('.btn-edit').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.currentTarget.getAttribute('data-id');
                const allEntries = await getEntriesFromDB();
                const entry = allEntries.find(en => en.id === id);
                if (!entry) return;

                editingEntryId = id;
                dateInput.value = entry.date;
                pauseSelect.value = entry.pause || 'keine';
                timeInput.value = entry.time;
                document.getElementById('location').value = entry.location;
                document.getElementById('involved').value = entry.involved || '';
                document.getElementById('witnesses').value = entry.witnesses || '';
                document.getElementById('description').value = entry.description;

                currentAttachment = entry.attachment || null;
                attachmentInput.value = ''; // clear input UI
                renderAttachmentPreview();

                document.querySelector('#diary-form button[type="submit"]').textContent = 'Änderungen speichern';
                document.querySelector('.form-section').scrollIntoView({ behavior: 'smooth' });
            });
        });
    }

    // --- Speech Recognition ---
    const micBtn = document.getElementById('mic-btn');
    const descriptionInput = document.getElementById('description');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    
    if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.lang = 'de-DE';
        recognition.continuous = false;
        recognition.interimResults = false;
        let isRecording = false;

        micBtn.addEventListener('click', () => {
            if (isRecording) recognition.stop();
            else recognition.start();
        });
        recognition.onstart = () => {
            isRecording = true;
            micBtn.classList.add('recording');
        };
        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            descriptionInput.value += descriptionInput.value ? ' ' + transcript : transcript;
        };
        recognition.onerror = (event) => {
            isRecording = false;
            micBtn.classList.remove('recording');
            if (event.error !== 'aborted') alert('Mikrofon-Fehler: ' + event.error);
        };
        recognition.onend = () => {
            isRecording = false;
            micBtn.classList.remove('recording');
        };
    } else {
        if(micBtn) micBtn.style.display = 'none';
    }

    // --- Print ---
    const printBtn = document.getElementById('print-btn');
    if (printBtn) {
        printBtn.addEventListener('click', () => {
            window.print();
        });
    }

    // --- Backup Export / Import ---
    const backupExportBtn = document.getElementById('backup-export-btn');
    const backupImportBtn = document.getElementById('backup-import-btn');
    const backupFileInput = document.getElementById('backup-file-input');

    if (backupExportBtn) {
        backupExportBtn.addEventListener('click', async () => {
            try {
                const entries = await getEntriesFromDB();
                if (entries.length === 0) {
                    alert("Es gibt keine Einträge zum Exportieren.");
                    return;
                }
                
                const dataStr = JSON.stringify(entries, null, 2);
                const blob = new Blob([dataStr], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                
                const a = document.createElement('a');
                a.href = url;
                const today = new Date().toISOString().split('T')[0];
                a.download = `tagebuch_backup_${today}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            } catch (error) {
                console.error("Export error:", error);
                alert("Fehler beim Erstellen des Backups.");
            }
        });
    }

    if (backupImportBtn && backupFileInput) {
        backupImportBtn.addEventListener('click', () => {
            backupFileInput.click();
        });

        backupFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (event) => {
                try {
                    const importedEntries = JSON.parse(event.target.result);
                    if (!Array.isArray(importedEntries)) throw new Error("Ungültiges Format.");

                    let importedCount = 0;
                    for (const entry of importedEntries) {
                        if (entry && entry.id) {
                            await saveEntryToDB(entry);
                            importedCount++;
                        }
                    }
                    
                    alert(`${importedCount} Einträge erfolgreich importiert!`);
                    loadEntries();
                } catch (error) {
                    console.error("Import error:", error);
                    alert("Fehler beim Importieren der Datei. Bitte stellen Sie sicher, dass es sich um eine gültige Backup-Datei (.json) handelt.");
                }
                backupFileInput.value = ''; // Reset input
            };
            reader.readAsText(file);
        });
    }

    function escapeHTML(str) {
        if (!str) return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
});
