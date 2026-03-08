const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const fileList = document.getElementById('file-list');
const fileListContainer = document.getElementById('file-list-container');
const btnMerge = document.getElementById('btn-merge');
const btnClear = document.getElementById('btn-clear');
const statusContainer = document.getElementById('status-container');
const progressBar = document.getElementById('progress-bar');
const statusText = document.getElementById('status-text');

let audioFiles = [];
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// Drag and Drop Handling
dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
});

function handleFiles(files) {
    const validFiles = Array.from(files).filter(file => file.name.toLowerCase().endsWith('.m4a'));
    
    if (validFiles.length > 0) {
        audioFiles = [...audioFiles, ...validFiles];
        
        // 要求通りファイル名で昇順ソート（数値対応）
        audioFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        
        console.log('Files loaded and sorted:', audioFiles.map(f => f.name));
        updateFileList();
        fileListContainer.classList.remove('hidden');
    }
}

function updateFileList() {
    fileList.innerHTML = '';
    audioFiles.forEach((file, index) => {
        const li = document.createElement('li');
        li.className = 'file-item';
        li.draggable = true;
        li.dataset.index = index;
        
        const size = (file.size / (1024 * 1024)).toFixed(2);
        li.innerHTML = `
            <div style="display:flex; align-items:center; gap:12px;">
                <span style="font-size:1.2rem; opacity:0.3;">⋮⋮</span>
                <div class="file-info">
                    <span class="file-name">${file.name}</span>
                    <span class="file-size">${size} MB</span>
                </div>
            </div>
            <button class="remove-btn" data-index="${index}" style="background:none; border:none; color:#ff4757; cursor:pointer; width:auto; padding:5px;">✕</button>
        `;
        
        // Drag events for reordering
        li.addEventListener('dragstart', () => {
            li.classList.add('dragging');
        });
        
        li.addEventListener('dragend', () => {
            li.classList.remove('dragging');
            updateFileList(); // Re-render to update indices
        });
        
        fileList.appendChild(li);
    });

    fileList.addEventListener('dragover', e => {
        e.preventDefault();
        const afterElement = getDragAfterElement(fileList, e.clientY);
        const dragging = document.querySelector('.dragging');
        if (afterElement == null) {
            fileList.appendChild(dragging);
        } else {
            fileList.insertBefore(dragging, afterElement);
        }
    });

    // Update internal array on drop
    fileList.addEventListener('drop', () => {
        const newOrder = Array.from(fileList.querySelectorAll('.file-item')).map(item => {
            return audioFiles[parseInt(item.dataset.index)];
        });
        audioFiles = newOrder;
    });

    // Remove file listener
    document.querySelectorAll('.remove-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const idx = parseInt(e.target.dataset.index);
            audioFiles.splice(idx, 1);
            if (audioFiles.length === 0) {
                fileListContainer.classList.add('hidden');
            }
            updateFileList();
        });
    });
}

function getDragAfterElement(container, y) {
    const draggableElements = [...container.querySelectorAll('.file-item:not(.dragging)')];
    
    return draggableElements.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;
        if (offset < 0 && offset > closest.offset) {
            return { offset: offset, element: child };
        } else {
            return closest;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

btnClear.addEventListener('click', () => {
    audioFiles = [];
    fileListContainer.classList.add('hidden');
    statusContainer.classList.add('hidden');
    updateFileList();
});

btnMerge.addEventListener('click', async () => {
    console.log('Merge button clicked. Files to merge:', audioFiles.length);
    if (audioFiles.length === 0) return;

    btnMerge.disabled = true;
    btnClear.disabled = true;
    statusContainer.classList.remove('hidden');
    statusText.innerText = '準備中...';
    
    try {
        // Ensure AudioContext is running (needed for Chrome/Safari)
        if (audioCtx.state === 'suspended') {
            await audioCtx.resume();
        }

        const audioBuffers = [];
        
        // 1. Decode each file
        for (let i = 0; i < audioFiles.length; i++) {
            statusText.innerText = `デコード中... (${i + 1}/${audioFiles.length})`;
            console.log(`Decoding file ${i + 1}: ${audioFiles[i].name}`);
            progressBar.style.width = `${(i / audioFiles.length) * 30}%`;
            
            const arrayBuffer = await audioFiles[i].arrayBuffer();
            try {
                const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
                audioBuffers.push(audioBuffer);
            } catch (decodeError) {
                console.error(`Failed to decode ${audioFiles[i].name}:`, decodeError);
                throw new Error(`ファイルのデコードに失敗しました: ${audioFiles[i].name}`);
            }
        }

        if (audioBuffers.length === 0) throw new Error('有効な音声データがありませんでした。');

        // 2. Concatenate buffers
        statusText.innerText = '音声を結合中...';
        console.log('Concatenating buffers...');
        progressBar.style.width = '40%';
        const mergedBuffer = mergeAudioBuffers(audioBuffers);

        // 3. Encode to MP3
        statusText.innerText = 'MP3にエンコード中...';
        console.log('Starting MP3 encoding with lamejs...');
        if (typeof lamejs === 'undefined') {
            throw new Error('エンコーダー(lamejs)が読み込まれていません。ネットワーク状況を確認してください。');
        }
        await encodeToMp3(mergedBuffer);

        statusText.innerText = '完了！ダウンロードを開始します';
        console.log('Encoding complete. Download triggered.');
        progressBar.style.width = '100%';
        
        setTimeout(() => {
            statusContainer.classList.add('hidden');
            btnMerge.disabled = false;
            btnClear.disabled = false;
        }, 3000);

    } catch (err) {
        console.error('Merge Process Error:', err);
        statusText.innerText = 'エラー: ' + err.message;
        statusText.style.color = '#ff4757';
        btnMerge.disabled = false;
        btnClear.disabled = false;
        // Reset color after 5 seconds
        setTimeout(() => { statusText.style.color = ''; }, 5000);
    }
});

function mergeAudioBuffers(buffers) {
    const totalLength = buffers.reduce((acc, buf) => acc + buf.length, 0);
    const numberOfChannels = Math.max(...buffers.map(buf => buf.numberOfChannels));
    const sampleRate = buffers[0].sampleRate;
    
    const mergedBuffer = audioCtx.createBuffer(numberOfChannels, totalLength, sampleRate);
    
    for (let channel = 0; channel < numberOfChannels; channel++) {
        const channelData = mergedBuffer.getChannelData(channel);
        let offset = 0;
        for (const buffer of buffers) {
            // Check if buffer has this channel
            if (channel < buffer.numberOfChannels) {
                channelData.set(buffer.getChannelData(channel), offset);
            }
            offset += buffer.length;
        }
    }
    return mergedBuffer;
}

async function encodeToMp3(audioBuffer) {
    const channels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const mp3encoder = new lamejs.Mp3Encoder(channels, sampleRate, 128); // 128kbps
    
    const samplesL = audioBuffer.getChannelData(0);
    const samplesR = channels > 1 ? audioBuffer.getChannelData(1) : samplesL;
    
    // Convert Float32 to Int16
    const intSamplesL = convertFloat32ToInt16(samplesL);
    const intSamplesR = convertFloat32ToInt16(samplesR);
    
    const mp3Data = [];
    const sampleBlockSize = 1152;
    
    for (let i = 0; i < intSamplesL.length; i += sampleBlockSize) {
        const leftChunk = intSamplesL.subarray(i, i + sampleBlockSize);
        const rightChunk = intSamplesR.subarray(i, i + sampleBlockSize);
        const mp3buf = mp3encoder.encodeBuffer(leftChunk, rightChunk);
        if (mp3buf.length > 0) {
            mp3Data.push(mp3buf);
        }
        
        // Update progress (from 40% to 90%)
        const progress = 40 + (i / intSamplesL.length) * 50;
        progressBar.style.width = `${progress}%`;
        
        // Yield to UI thread periodically
        if (i % (sampleBlockSize * 10) === 0) {
            await new Promise(r => setTimeout(r, 0));
        }
    }
    
    const endBuf = mp3encoder.flush();
    if (endBuf.length > 0) {
        mp3Data.push(endBuf);
    }
    
    const blob = new Blob(mp3Data, { type: 'audio/mp3' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `merged_${new Date().getTime()}.mp3`;
    a.click();
}

function convertFloat32ToInt16(buffer) {
    let l = buffer.length;
    let buf = new Int16Array(l);
    while (l--) {
        let s = Math.max(-1, Math.min(1, buffer[l]));
        buf[l] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return buf;
}
