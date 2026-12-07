(() => {
    if (document.getElementById('medicode-chat')) return;

    const PREFS_KEY = 'medicode-voice-assistant-prefs';
    const loadPrefs = () => {
        try {
            return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
        } catch {
            return {};
        }
    };
    const savePrefs = (prefs) => {
        try {
            localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        } catch {}
    };

    const prefs = loadPrefs();
    const initialAutoVoice = prefs.autoVoiceReplies !== false;
    const initialLanguage = ['auto', 'en-IN', 'te-IN', 'hi-IN'].includes(prefs.language) ? prefs.language : 'auto';

    const root = document.createElement('section');
    root.id = 'medicode-chat';
    root.innerHTML = `
        <button class="mc-chat-toggle" type="button" aria-label="Open MedCode chat" aria-expanded="false" aria-controls="mc-chat-panel">
            <i class="fas fa-comment-medical" aria-hidden="true"></i>
        </button>
        <div class="mc-chat-panel" id="mc-chat-panel" role="dialog" aria-modal="false" aria-labelledby="mc-chat-title" hidden>
            <header class="mc-chat-header">
                <div class="mc-chat-title-wrap">
                    <span class="mc-chat-mark" aria-hidden="true"><i class="fas fa-heart-pulse"></i></span>
                    <div><h2 id="mc-chat-title">MedCode AI Voice Assistant</h2><p>Ask by voice or text — medical coding and more</p></div>
                </div>
                <div class="mc-chat-header-actions">
                    <button class="mc-chat-close" type="button" aria-label="Close chat"><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
            </header>
            <div class="mc-chat-messages" role="log" aria-live="polite" aria-relevant="additions text"></div>
            <p class="mc-chat-disclaimer">Educational information only, not a diagnosis or a substitute for care. Please don’t share identifying or private health information.</p>
            <div class="mc-chat-voice-tools" aria-label="Voice controls">
                <button class="mc-chat-autovoice" type="button" aria-pressed="${String(initialAutoVoice)}" aria-label="${initialAutoVoice ? 'Disable automatic voice replies' : 'Enable automatic voice replies'}"><i class="fas ${initialAutoVoice ? 'fa-volume-high' : 'fa-volume-xmark'}" aria-hidden="true"></i><span>${initialAutoVoice ? 'Voice replies on' : 'Voice replies off'}</span></button>
                <label class="mc-chat-language-label" for="mc-chat-language">Language</label>
                <select class="mc-chat-language" id="mc-chat-language" aria-label="Speech language">
                    <option value="auto">Auto</option>
                    <option value="en-IN">English</option>
                    <option value="te-IN">Telugu</option>
                    <option value="hi-IN">Hindi</option>
                </select>
                <button class="mc-chat-stop" type="button" aria-label="Stop voice activity" disabled><i class="fas fa-stop" aria-hidden="true"></i><span>Stop</span></button>
            </div>
            <p class="mc-chat-status" id="mc-chat-status" role="status" aria-live="polite">Ready. Click the microphone to speak or type a question.</p>
            <form class="mc-chat-form">
                <label class="mc-chat-sr-only" for="mc-chat-input">Ask a medical or MedCode question</label>
                <button class="mc-chat-mic" type="button" aria-label="Start microphone" title="Start microphone"><i class="fas fa-microphone" aria-hidden="true"></i></button>
                <input id="mc-chat-input" name="message" type="text" maxlength="1200" autocomplete="off" placeholder="Ask anything — health, coding, science, world..." required>
                <button type="submit" aria-label="Send message"><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
            </form>
        </div>`;
    document.body.append(root);

    const toggle = root.querySelector('.mc-chat-toggle');
    const panel = root.querySelector('.mc-chat-panel');
    const close = root.querySelector('.mc-chat-close');
    const messages = root.querySelector('.mc-chat-messages');
    const form = root.querySelector('.mc-chat-form');
    const input = root.querySelector('#mc-chat-input');
    const mic = root.querySelector('.mc-chat-mic');
    const send = form.querySelector('button[type="submit"]');
    const status = root.querySelector('.mc-chat-status');
    const autoVoiceButton = root.querySelector('.mc-chat-autovoice');
    const stopButton = root.querySelector('.mc-chat-stop');
    const languageSelect = root.querySelector('.mc-chat-language');
    languageSelect.value = initialLanguage;

    const history = [];
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hasMediaRecorder = Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

    let recognition = null;
    let isListening = false;
    let isSending = false;
    let speechErrorShown = false;
    let autoVoiceReplies = initialAutoVoice;
    let speakSessionId = 0;
    let activeSpeakButton = null;
    let activeFetchController = null;
    let activeStopListening = null;
    let availableVoices = [];

    const refreshVoices = () => {
        if ('speechSynthesis' in window) {
            availableVoices = window.speechSynthesis.getVoices() || [];
        }
    };
    refreshVoices();
    if ('speechSynthesis' in window && typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    }

    const syncStopButton = () => {
        const isSpeaking = root.dataset.voiceState === 'speaking';
        stopButton.disabled = !(isListening || isSpeaking || isSending);
    };

    const setVoiceState = (state, message) => {
        status.dataset.state = state;
        status.textContent = message;
        root.dataset.voiceState = state;
        syncStopButton();
    };

    const selectedSpeechLanguage = () => {
        const selected = languageSelect.value;
        if (selected !== 'auto') return selected;
        return /^(te|hi)/i.test(navigator.language || '') ? navigator.language : 'en-IN';
    };

    const speechLanguageForText = (text) => {
        if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
        if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
        return languageSelect.value === 'hi-IN' ? 'hi-IN' : languageSelect.value === 'te-IN' ? 'te-IN' : 'en-IN';
    };

    const cleanSpeechText = (text) => String(text || '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`#>~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const splitSpeechChunks = (text) => {
        const cleaned = cleanSpeechText(text);
        if (!cleaned) return [];
        const parts = cleaned.match(/[^.!?।\n]+[.!?।\n]*/g) || [cleaned];
        const chunks = [];
        let buffer = '';
        for (const part of parts) {
            const trimmed = part.trim();
            if (!trimmed) continue;
            if ((buffer + ' ' + trimmed).trim().length <= 190) {
                buffer = (buffer + ' ' + trimmed).trim();
            } else {
                if (buffer) chunks.push(buffer);
                if (trimmed.length <= 220) {
                    buffer = trimmed;
                } else {
                    const words = trimmed.split(/\s+/);
                    let line = '';
                    for (const word of words) {
                        if ((line + ' ' + word).trim().length > 190) {
                            if (line) chunks.push(line);
                            line = word;
                        } else {
                            line = (line + ' ' + word).trim();
                        }
                    }
                    buffer = line;
                }
            }
        }
        if (buffer) chunks.push(buffer);
        return chunks;
    };

    const pickVoiceForLang = (lang) => {
        if (!availableVoices.length) refreshVoices();
        const lower = lang.toLowerCase();
        const prefix = lower.split('-')[0];
        return availableVoices.find(v => v.lang?.toLowerCase() === lower)
            || availableVoices.find(v => v.lang?.toLowerCase().startsWith(prefix))
            || null;
    };

    const clearActiveSpeakButton = () => {
        if (activeSpeakButton) {
            activeSpeakButton.setAttribute('aria-pressed', 'false');
            activeSpeakButton.innerHTML = '<i class="fas fa-volume-high" aria-hidden="true"></i><span>Listen</span>';
            activeSpeakButton = null;
        }
    };

    const stopSpeaking = (nextMessage = null) => {
        speakSessionId += 1;
        clearActiveSpeakButton();
        if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
        }
        if (nextMessage !== null) {
            setVoiceState('ready', nextMessage);
        } else if (root.dataset.voiceState === 'speaking') {
            setVoiceState('ready', 'Ready.');
        } else {
            syncStopButton();
        }
    };

    const speak = (text, { force = false, triggerButton = null } = {}) => {
        if ((!autoVoiceReplies && !force) || !text) {
            if (!autoVoiceReplies && !force) setVoiceState('ready', 'Voice replies are off.');
            return;
        }
        if (!('speechSynthesis' in window)) {
            setVoiceState('unavailable', 'Browser text-to-speech unavailable.');
            return;
        }

        const chunks = splitSpeechChunks(text);
        if (!chunks.length) return;

        speakSessionId += 1;
        const currentSession = speakSessionId;
        clearActiveSpeakButton();
        if (triggerButton) {
            activeSpeakButton = triggerButton;
            activeSpeakButton.setAttribute('aria-pressed', 'true');
            activeSpeakButton.innerHTML = '<i class="fas fa-stop" aria-hidden="true"></i><span>Stop</span>';
        }

        window.speechSynthesis.cancel();
        const lang = speechLanguageForText(text);
        const matchedVoice = pickVoiceForLang(lang);

        let index = 0;
        const speakNextChunk = () => {
            if (currentSession !== speakSessionId) return;
            if (index >= chunks.length) {
                clearActiveSpeakButton();
                setVoiceState('ready', 'Ready.');
                return;
            }
            const utterance = new SpeechSynthesisUtterance(chunks[index]);
            utterance.lang = lang;
            if (matchedVoice) utterance.voice = matchedVoice;
            utterance.rate = 0.98;
            utterance.onstart = () => {
                if (currentSession !== speakSessionId) return;
                setVoiceState('speaking', 'Speaking...');
            };
            utterance.onend = () => {
                if (currentSession !== speakSessionId) return;
                index += 1;
                speakNextChunk();
            };
            utterance.onerror = (event) => {
                if (currentSession !== speakSessionId) return;
                if (event.error === 'interrupted' || event.error === 'canceled') return;
                clearActiveSpeakButton();
                setVoiceState('ready', 'Voice reply unavailable on this device.');
            };
            window.speechSynthesis.speak(utterance);
        };

        setVoiceState('speaking', 'Speaking...');
        speakNextChunk();
    };

    const updateAutoVoiceUI = () => {
        autoVoiceButton.setAttribute('aria-pressed', String(autoVoiceReplies));
        autoVoiceButton.setAttribute('aria-label', autoVoiceReplies ? 'Disable automatic voice replies' : 'Enable automatic voice replies');
        autoVoiceButton.innerHTML = `<i class="fas ${autoVoiceReplies ? 'fa-volume-high' : 'fa-volume-xmark'}" aria-hidden="true"></i><span>${autoVoiceReplies ? 'Voice replies on' : 'Voice replies off'}</span>`;
    };

    autoVoiceButton.addEventListener('click', () => {
        autoVoiceReplies = !autoVoiceReplies;
        savePrefs({ autoVoiceReplies, language: languageSelect.value });
        updateAutoVoiceUI();
        if (!autoVoiceReplies) {
            stopSpeaking('Voice replies are off.');
        } else {
            setVoiceState('ready', 'Voice replies are on.');
        }
    });

    languageSelect.addEventListener('change', () => {
        savePrefs({ autoVoiceReplies, language: languageSelect.value });
        if (recognition) recognition.lang = selectedSpeechLanguage();
        const label = languageSelect.options[languageSelect.selectedIndex]?.text || 'Auto';
        if (!isListening && !isSending) {
            setVoiceState('ready', `Speech language set to ${label}.`);
        }
    });

    stopButton.addEventListener('click', () => {
        if (isListening && typeof activeStopListening === 'function') {
            activeStopListening();
            return;
        }
        if (isSending && activeFetchController) {
            activeFetchController.abort();
            return;
        }
        stopSpeaking('Speaking stopped.');
    });

    const appendMessage = (role, text, { pending = false, isError = false } = {}) => {
        const message = document.createElement('div');
        message.className = `mc-chat-message mc-chat-message-${role}`;
        if (pending) message.classList.add('mc-chat-pending');
        if (isError) message.setAttribute('role', 'alert');

        const body = document.createElement('div');
        body.className = 'mc-chat-message-text';
        body.textContent = text;
        message.append(body);

        if (role === 'assistant' && !pending && !isError && 'speechSynthesis' in window) {
            const actions = document.createElement('div');
            actions.className = 'mc-chat-message-actions';
            const speakBtn = document.createElement('button');
            speakBtn.type = 'button';
            speakBtn.className = 'mc-chat-speak-btn';
            speakBtn.setAttribute('aria-pressed', 'false');
            speakBtn.setAttribute('aria-label', 'Listen to this reply');
            speakBtn.innerHTML = '<i class="fas fa-volume-high" aria-hidden="true"></i><span>Listen</span>';
            speakBtn.addEventListener('click', () => {
                if (activeSpeakButton === speakBtn) {
                    stopSpeaking('Speaking stopped.');
                } else {
                    speak(text, { force: true, triggerButton: speakBtn });
                }
            });
            actions.append(speakBtn);
            message.append(actions);
        }

        messages.append(message);
        messages.scrollTop = messages.scrollHeight;
        return message;
    };

    const setOpen = (open) => {
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Close MedCode chat' : 'Open MedCode chat');
        if (open) {
            input.focus();
        } else {
            if (isListening && typeof activeStopListening === 'function') activeStopListening(true);
            stopSpeaking();
        }
    };

    const welcomeText = 'Hello! I am MedCode AI Voice Assistant. I can help with medical coding, billing, revenue-cycle management, training, translations, technology, business, careers, and general knowledge. How can I help you today?';
    appendMessage('assistant', welcomeText);
    setOpen(false);
    toggle.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => {
        setOpen(false);
        toggle.focus();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !panel.hidden) {
            if (isListening && typeof activeStopListening === 'function') {
                activeStopListening(true);
                return;
            }
            if (root.dataset.voiceState === 'speaking') {
                stopSpeaking('Speaking stopped.');
                return;
            }
            setOpen(false);
            toggle.focus();
        }
    });

    const getOfflineReply = (message) => {
        const msg = message.toLowerCase();
        const codingReply = (() => {
            const generalCoding = 'Educational coding guidance only. Always verify against current official coding guidelines, documentation, and payer policy before final coding decisions.';

            if (/\b(what is medical coding|medical coding definition|define medical coding|medical coder)\b/i.test(msg)) {
                return 'Medical coding is the process of translating healthcare diagnoses, procedures, services, and supplies into standard codes such as ICD-10-CM, CPT, and HCPCS. These codes support reimbursement, quality reporting, data analysis, and compliance. ' + generalCoding;
            }
            if (/\b(icd[- ]?10|icd10|icd-10-cm|diagnosis coding|code first|excludes1|excludes2|laterality|7th character|placeholder x|z codes)\b/i.test(msg)) {
                return 'ICD-10-CM is the diagnosis coding system. Key rules include specificity, laterality, 7th-character extension, placeholder X when needed, code-first and use-additional guidance, Excludes1/Excludes2, and sequencing for the principal diagnosis. Always assign the most specific code supported by documentation. ' + generalCoding;
            }
            if (/\b(principal diagnosis|first[- ]listed diagnosis|secondary diagnosis|sequencing)\b/i.test(msg)) {
                return 'Sequencing follows official guidelines and the reason for the encounter. The principal or first-listed diagnosis is the condition chiefly responsible for the encounter, with secondary diagnoses added when supported. Documentation must support both the diagnosis and the code sequence. ' + generalCoding;
            }
            if (/\b(cpt|e\/m|evaluation and management|mdm|medical decision making|new patient|established patient|time[- ]based coding)\b/i.test(msg)) {
                return 'CPT includes Category I services. E/M coding uses patient type, history, examination, MDM, and sometimes time. New vs established patient status and the final level depend on documentation and the visit type. ' + generalCoding;
            }
            if (/\b(modifier|modifier 25|modifier 59|modifier 57|modifier 50|modifier 26|modifier 51|modifier 76|rt|lt|tc|xe|xp|xs|xu|95)\b/i.test(msg)) {
                return 'Modifiers explain unusual circumstances and should never be used without documentation support. Examples include Modifier 25 for a separately identifiable E/M on the same day as a procedure, Modifier 59 for a distinct service, Modifier 26 for the professional component, Modifier 50 for bilateral services, RT/LT for laterality, and TC for the technical component. ' + generalCoding;
            }
            if (/\b(hcpcs|hcpcs level ii|level ii|dme|durable medical equipment|j code|ambulance|supplies|orthotic|prosthetic)\b/i.test(msg)) {
                return 'HCPCS Level II covers supplies, DME, ambulance services, drugs, orthotics/prosthetics, and other items not fully described in CPT. Use depends on the item/service description, medical necessity, and payer policy. ' + generalCoding;
            }
            if (/\b(denial|appeal|medical necessity|audit|reimbursement|claims processing|coding audit|documentation improvement|query)\b/i.test(msg)) {
                return 'Denials usually involve missing documentation, unsupported medical necessity, incorrect code selection, modifier misuse, or payer policy mismatch. Review the chart, check coding against the documentation, and assess whether an appeal or clinical validation query is necessary. ' + generalCoding;
            }
            if (/\b(coding guidelines|official guidelines|chapter guidelines|conventions|includes|inclusion terms|nec|nos|manifestation|etiology)\b/i.test(msg)) {
                return 'Official coding guidelines govern code selection. They address chapter instructions, includes and excludes notes, code-first and use-additional guidance, NEC/NOS, signs and symptoms, and sequencing of etiology and manifestation. Code to the highest specificity supported by the record. ' + generalCoding;
            }
            if (/\b(surgery|global surgical package|modifier 51|modifier 58|modifier 78|modifier 79|multiple procedures|bilateral)\b/i.test(msg)) {
                return 'Surgery coding depends on the operative note, global period, laterality, staging, and whether multiple procedures were performed. Modifiers such as 51, 58, 78, and 79 often affect bundling and reimbursement. ' + generalCoding;
            }
            if (/\b(quality|compliance|hipaa|coding compliance|cpc exam|cpc training|medical terminology|anatomy)\b/i.test(msg)) {
                return 'Strong coding practice depends on documentation quality, medical terminology, anatomy and physiology, and compliance standards. CPC preparation typically includes ICD-10-CM, CPT, HCPCS, modifiers, coding conventions, and reimbursement concepts. ' + generalCoding;
            }
            return null;
        })();

        if (codingReply) return codingReply;

        if (/\b(hi+|hello|hey|hhii|namaste|greetings?|good (morning|afternoon|evening))\b/i.test(msg)) {
            return 'Hello! Welcome to MedCode Assistant. I can help with medical coding, billing, training, documentation, and healthcare information. Ask about ICD-10-CM, CPT, HCPCS, modifiers, E/M, denials, or coding guidelines.';
        }
        if (/\b(services?|what do you (do|offer)|medical coding|medical billing|revenue cycle|coding audit|insurance verification|claims processing)\b/i.test(msg)) {
            return 'MedCode offers medical coding (ICD-10, CPT, and HCPCS), medical billing, revenue cycle management, coding audits, insurance verification, and claims processing. See the Services page for details.';
        }
        if (/\b(training|courses?|cpc|enroll|classes?)\b/i.test(msg)) {
            return 'MedCode provides CPC-related training covering ICD-10-CM, CPT, HCPCS, medical terminology, anatomy, coding conventions, and exam preparation. Enrollment is available through the Contact page.';
        }
        if (/\b(translat(?:e|ion|ions)|hospital[- ]to[- ]hospital|file transfer)\b/i.test(msg)) {
            return 'MedCode’s Medical Code Translations service supports transfer summaries, histories, treatment plans, consent forms, lab reports, and imaging summaries for hospital-to-hospital transfers.';
        }
        if (/\b(contact|phone|email|address|location|office|working hours|hours)\b/i.test(msg)) {
            return 'The Contact page lists MedCode’s office in Visakhapatnam, Andhra Pradesh, India, and working hours Monday through Saturday, 9:00 AM to 6:00 PM. Please use the Contact page form for current contact details.';
        }
        if (/\b(chest pain|chest pressure|pain in (my )?chest)\b/i.test(msg)) {
            return 'Chest pain can be urgent. If you have chest pain or pressure, especially with shortness of breath, sweating, nausea, faintness, or pain spreading to your arm or jaw, contact local emergency services now.';
        }
        if (/\b(fever|feaver|febrile|temperature)\b/i.test(msg)) {
            return 'For a mild fever, rest and drink fluids; medicine may not be needed if you feel comfortable. For an adult who wants symptom relief, paracetamol (acetaminophen) is commonly used; follow the package directions and do not combine it with other products containing the same ingredient. Ask a pharmacist first if you are pregnant, have liver or kidney disease, stomach ulcers, take blood thinners, or use other medicines. Do not give aspirin to children, and ask a pharmacist or pediatrician about medicine for a child. Seek urgent care for trouble breathing, confusion, a stiff neck, severe dehydration, or rapidly worsening symptoms. Contact a clinician if the fever is very high or lasts more than 3 days.';
        }
        if (/\b(body aches?|body pains?|muscle aches?|muscle pain|aches all over|pain all over|whole body hurts)\b/i.test(msg)) {
            return 'For mild, generalized body aches, rest, drink fluids, and consider whether recent exercise or an illness could be contributing. An adult may use paracetamol (acetaminophen) according to the package directions if normally safe for them; do not combine products containing the same ingredient. Ask a pharmacist or clinician first if pregnant, taking other medicines, or living with a chronic condition. Seek urgent care for chest pain, trouble breathing, fainting, confusion, severe weakness, or dark urine. Contact a clinician if pain is severe, worsening, or not improving.';
        }
        return 'Hello! I am MedCode AI Assistant. I can assist you with general health topics, medical coding (ICD-10, CPT, HCPCS), CPC training courses, translations, and technical questions. How can I help you today?';
    };

    const submitMessage = async (rawMessage) => {
        const message = String(rawMessage || '').trim();
        if (!message || isSending) return;

        stopSpeaking();
        appendMessage('user', message);
        input.value = '';
        input.disabled = true;
        send.disabled = true;
        mic.disabled = true;
        isSending = true;
        activeFetchController = new AbortController();
        setVoiceState('processing', 'Thinking...');
        const pending = appendMessage('assistant', 'Thinking...', { pending: true });

        try {
            const response = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message,
                    history: history.slice(-8),
                    language: languageSelect.value
                }),
                signal: activeFetchController.signal
            });

            let data = null;
            const contentType = response.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                try { data = await response.json(); } catch {}
            }

            pending.remove();

            if (response.ok && data && data.reply) {
                appendMessage('assistant', data.reply);
                history.push({ role: 'user', text: message }, { role: 'assistant', text: data.reply });
                speak(data.reply);
            } else {
                const fallback = getOfflineReply(message);
                if (fallback) {
                    appendMessage('assistant', fallback);
                    history.push({ role: 'user', text: message }, { role: 'assistant', text: fallback });
                    speak(fallback);
                } else {
                    const errorText = (data && data.error) ? data.error : 'The assistant could not reply right now. Please try again.';
                    appendMessage('assistant', errorText, { isError: true });
                    setVoiceState('unavailable', errorText);
                }
            }
        } catch (error) {
            pending.remove();
            if (error.name === 'AbortError') {
                setVoiceState('ready', 'Request cancelled.');
            } else {
                const fallback = getOfflineReply(message);
                if (fallback) {
                    appendMessage('assistant', fallback);
                    history.push({ role: 'user', text: message }, { role: 'assistant', text: fallback });
                    speak(fallback);
                } else {
                    const errorText = 'The assistant could not reply right now. Please try again.';
                    appendMessage('assistant', errorText, { isError: true });
                    setVoiceState('unavailable', errorText);
                }
            }
        } finally {
            isSending = false;
            activeFetchController = null;
            input.disabled = false;
            send.disabled = false;
            mic.disabled = false;
            if (status.dataset.state === 'processing') setVoiceState('ready', 'Ready.');
            syncStopButton();
            input.focus();
        }
    };

    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            if (event.isComposing || event.keyCode === 229) return;
            form.requestSubmit();
        }
    });

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        submitMessage(input.value);
    });

    const blobToBase64 = (blob) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = String(reader.result || '');
            const commaIndex = result.indexOf(',');
            resolve(commaIndex === -1 ? '' : result.slice(commaIndex + 1));
        };
        reader.onerror = () => reject(new Error('Failed to read audio recording.'));
        reader.readAsDataURL(blob);
    });

    const startSpeechRecognitionFallback = () => {
        if (!SpeechRecognition) return false;
        if (!recognition) {
            recognition = new SpeechRecognition();
            recognition.continuous = false;
            recognition.interimResults = true;
            recognition.maxAlternatives = 1;

            recognition.onstart = () => {
                isListening = true;
                speechErrorShown = false;
                mic.classList.add('is-listening');
                mic.setAttribute('aria-label', 'Stop microphone');
                mic.title = 'Stop microphone';
                setVoiceState('listening', 'Listening... Speak now.');
                activeStopListening = () => {
                    try { recognition.stop(); } catch {}
                };
            };

            recognition.onresult = (event) => {
                let transcript = '';
                let isFinal = false;
                for (let i = event.resultIndex; i < event.results.length; i += 1) {
                    transcript += event.results[i][0].transcript;
                    if (event.results[i].isFinal) isFinal = true;
                }
                const clean = transcript.trim();
                if (!clean) return;
                input.value = clean;
                if (isFinal) {
                    try { recognition.stop(); } catch {}
                    setVoiceState('ready', `Heard: "${clean.length > 48 ? clean.slice(0, 48) + '...' : clean}"`);
                    submitMessage(clean);
                }
            };

            recognition.onerror = (event) => {
                if (event.error === 'no-speech' || event.error === 'aborted') return;
                if (speechErrorShown) return;
                speechErrorShown = true;
                if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
                    setVoiceState('permission-denied', 'Microphone permission denied. Allow access or type your question.');
                } else if (event.error === 'audio-capture') {
                    setVoiceState('permission-denied', 'No microphone was found. Check your device or type your question.');
                } else {
                    setVoiceState('unavailable', 'Browser voice recognition is unavailable. Type your question instead.');
                }
            };

            recognition.onend = () => {
                isListening = false;
                activeStopListening = null;
                mic.classList.remove('is-listening');
                mic.setAttribute('aria-label', 'Start microphone');
                mic.title = 'Start microphone';
                if (status.dataset.state === 'listening') setVoiceState('ready', 'Ready.');
                syncStopButton();
            };
        }

        if (isListening) {
            recognition.stop();
            return true;
        }

        stopSpeaking();
        recognition.lang = selectedSpeechLanguage();
        setVoiceState('permission', 'Requesting microphone permission...');
        try {
            recognition.start();
        } catch {
            setVoiceState('unavailable', 'Could not start browser voice recognition. Type your question instead.');
        }
        return true;
    };

    if (hasMediaRecorder) {
        let recorder = null;
        let recorderStream = null;
        let recorderChunks = [];
        let audioContext = null;
        let vadTimer = null;
        let maxDurationTimer = null;
        let cancelRecording = false;

        const pickMimeType = () => {
            const candidates = [
                'audio/webm;codecs=opus',
                'audio/webm',
                'audio/mp4',
                'audio/ogg;codecs=opus',
                'audio/ogg'
            ];
            if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
            return candidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
        };

        const cleanupAudioGraph = () => {
            if (vadTimer) {
                clearInterval(vadTimer);
                vadTimer = null;
            }
            if (maxDurationTimer) {
                clearTimeout(maxDurationTimer);
                maxDurationTimer = null;
            }
            mic.style.removeProperty('--mc-mic-level');
            if (audioContext) {
                audioContext.close().catch(() => {});
                audioContext = null;
            }
            recorderStream?.getTracks().forEach(track => track.stop());
            recorderStream = null;
        };

        const finishRecording = (cancelled = false) => {
            cancelRecording = cancelled;
            if (recorder && recorder.state === 'recording') {
                try { recorder.stop(); } catch {}
            }
        };

        mic.title = 'Start voice assistant';
        mic.addEventListener('click', async () => {
            if (isSending) return;
            if (recorder && recorder.state === 'recording') {
                finishRecording(false);
                return;
            }

            stopSpeaking();
            cancelRecording = false;

            try {
                setVoiceState('permission', 'Requesting microphone permission...');
                recorderStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true
                    }
                });

                recorderChunks = [];
                const preferredMime = pickMimeType();
                recorder = preferredMime
                    ? new MediaRecorder(recorderStream, { mimeType: preferredMime })
                    : new MediaRecorder(recorderStream);

                let hasDetectedSpeech = false;
                let speechStartMs = 0;
                const startedAt = Date.now();
                let lastSpeechAt = startedAt;

                recorder.ondataavailable = (event) => {
                    if (event.data && event.data.size > 0) recorderChunks.push(event.data);
                };

                recorder.onstart = () => {
                    isListening = true;
                    activeStopListening = (cancelled = false) => finishRecording(cancelled);
                    mic.classList.add('is-listening');
                    mic.setAttribute('aria-label', 'Stop microphone');
                    mic.title = 'Stop microphone';
                    setVoiceState('listening', 'Listening... Speak now (auto-sends when you pause).');

                    const AudioCtx = window.AudioContext || window.webkitAudioContext;
                    if (AudioCtx) {
                        try {
                            audioContext = new AudioCtx();
                            const source = audioContext.createMediaStreamSource(recorderStream);
                            const analyser = audioContext.createAnalyser();
                            analyser.fftSize = 1024;
                            source.connect(analyser);
                            const samples = new Uint8Array(analyser.fftSize);

                            vadTimer = setInterval(() => {
                                if (!recorder || recorder.state !== 'recording') return;
                                analyser.getByteTimeDomainData(samples);
                                let sumSq = 0;
                                for (let i = 0; i < samples.length; i += 1) {
                                    const normalized = (samples[i] - 128) / 128;
                                    sumSq += normalized * normalized;
                                }
                                const rms = Math.sqrt(sumSq / samples.length);
                                const level = Math.min(1, Math.max(0, (rms - 0.01) * 9));
                                mic.style.setProperty('--mc-mic-level', level.toFixed(2));

                                const now = Date.now();
                                if (rms > 0.022) {
                                    if (!speechStartMs) speechStartMs = now;
                                    if (now - speechStartMs >= 110) hasDetectedSpeech = true;
                                    lastSpeechAt = now;
                                } else {
                                    speechStartMs = 0;
                                    if (hasDetectedSpeech && now - lastSpeechAt >= 1650) {
                                        finishRecording(false);
                                    } else if (!hasDetectedSpeech && now - startedAt >= 9000) {
                                        cancelRecording = true;
                                        finishRecording(true);
                                        setVoiceState('ready', 'No speech detected. Click the microphone and speak clearly.');
                                    }
                                }
                            }, 80);
                        } catch {}
                    }

                    maxDurationTimer = setTimeout(() => {
                        if (recorder && recorder.state === 'recording') {
                            finishRecording(false);
                        }
                    }, 45_000);
                };

                recorder.onerror = () => {
                    isListening = false;
                    activeStopListening = null;
                    mic.classList.remove('is-listening');
                    mic.setAttribute('aria-label', 'Start microphone');
                    mic.title = 'Start voice assistant';
                    cleanupAudioGraph();
                    setVoiceState('unavailable', 'Audio recording failed. Type your question instead.');
                };

                recorder.onstop = async () => {
                    const wasCancelled = cancelRecording;
                    isListening = false;
                    activeStopListening = null;
                    mic.classList.remove('is-listening');
                    mic.setAttribute('aria-label', 'Start microphone');
                    mic.title = 'Start voice assistant';
                    cleanupAudioGraph();

                    if (wasCancelled) {
                        if (status.dataset.state === 'listening') setVoiceState('ready', 'Voice input cancelled.');
                        syncStopButton();
                        return;
                    }

                    const blob = new Blob(recorderChunks, { type: recorder.mimeType || preferredMime || 'audio/webm' });
                    if (!recorderChunks.length || blob.size < 800) {
                        setVoiceState('ready', 'No speech recorded. Click the microphone and speak clearly.');
                        return;
                    }

                    setVoiceState('processing', 'Transcribing your voice...');
                    mic.disabled = true;

                    try {
                        const base64Audio = await blobToBase64(blob);
                        if (!base64Audio) throw new Error('Empty audio recording.');

                        const response = await fetch('/api/transcribe', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                audio: base64Audio,
                                mimeType: blob.type || 'audio/webm',
                                language: languageSelect.value
                            })
                        });
                        const data = await response.json().catch(() => null);

                        if (response.status === 503 && SpeechRecognition) {
                            mic.disabled = false;
                            setVoiceState('ready', 'Using browser speech recognition...');
                            startSpeechRecognitionFallback();
                            return;
                        }

                        if (!response.ok || !data?.text) {
                            throw new Error(data?.error || 'Audio transcription is unavailable right now.');
                        }

                        const transcript = data.text.trim();
                        if (!transcript) {
                            setVoiceState('ready', 'No speech was detected. Please try again.');
                            return;
                        }

                        input.value = transcript;
                        setVoiceState('ready', `Heard: "${transcript.length > 48 ? transcript.slice(0, 48) + '...' : transcript}"`);
                        await submitMessage(transcript);
                    } catch (error) {
                        setVoiceState('unavailable', error.message || 'Transcription unavailable. Type your question instead.');
                    } finally {
                        if (!isSending) mic.disabled = false;
                        syncStopButton();
                    }
                };

                recorder.start(250);
            } catch (error) {
                cleanupAudioGraph();
                if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
                    setVoiceState('permission-denied', 'No microphone was found. Check your device or type your question.');
                } else {
                    setVoiceState('permission-denied', 'Microphone permission denied. Allow access or type your question.');
                }
            }
        });
    } else if (SpeechRecognition) {
        mic.title = 'Start voice assistant';
        mic.addEventListener('click', () => {
            if (!isSending) startSpeechRecognitionFallback();
        });
    } else {
        mic.disabled = true;
        mic.title = 'Voice input is not supported in this browser';
        setVoiceState('unavailable', 'Browser voice recognition unavailable. You can type instead.');
    }
})();
