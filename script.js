// 1. ตั้งค่าแผนที่
const map = L.map('map', { zoomControl: false });
L.control.zoom({ position: 'bottomleft' }).addTo(map);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

let selectedSeats = [];
let userMarker = null;
let routingControl = null;
let watchId = null;
let travelMode = 'walking';
let isUserSelecting = false;
let isNavigating = false; // ตัวแปรใหม่สำหรับหยุดการจำลองที่นั่งขณะนำทาง

// 2. ข้อมูลสถานที่
const rooms = [
    { name: "Kommons by KBank", lat: 16.74776, lng: 100.1930, desc: "อาคาร ปราบไตรจักร 1", seats: "ใช้งานอยู่ 11/45", status: "ว่างมาก", type: "success", singleUsed: 1, trend: "stable", isPredicting: false },
    { name: "New Creative Space", lat: 16.7468, lng: 100.1922, desc: "อาคาร QS", seats: "ใช้งานอยู่ 35/45", status: "เริ่มแออัด", type: "warning", singleUsed: 5, trend: "stable", isPredicting: false },
    { name: "CSIT Co-Working", lat: 16.7423, lng: 100.1936, desc: "อาคาร SC2 คณะวิทยาศาสตร์", seats: "ใช้งานอยู่ 41/45", status: "ห้องเต็ม", type: "danger", singleUsed: 3, trend: "stable", isPredicting: false },
    { name: "CITCOMS", lat: 16.7474, lng: 100.1953, desc: "อาคาร เทคโนโลยีสารสนเทศ", seats: "ใช้งานอยู่ 17/45", status: "ว่างมาก", type: "success", singleUsed: 2, trend: "stable", isPredicting: false },
    { name: "IRA Zone", lat: 16.7459, lng: 100.1937, desc: "สำนักหอสมุด มหาวิทยาลัยนเรศวร", seats: "ใช้งานอยู่ 35/45", status: "ห้องเต็ม", type: "danger", singleUsed: 5, trend: "stable", isPredicting: false }
];

function createStatusIcon(type) {
    return L.divIcon({
        html: '<i class="fa-solid fa-house-laptop"></i>',
        className: `custom-icon icon-${type}`,
        iconSize: [40, 40],
        iconAnchor: [20, 20]
    });
}

// 3. ระบบผังที่นั่ง
function renderSeatingGrid(roomData) {
    const grid = document.getElementById('seatingGrid');
    grid.innerHTML = '';
    const totalUsed = parseInt(roomData.seats.match(/\d+/)[0]);
    const groupUsedLimit = totalUsed - roomData.singleUsed;
    let groupSeatCounter = 0;
    let singleSeatCounter = 0;

    for (let t = 1; t <= 9; t++) {
        const table = document.createElement('div');
        table.className = 'table-unit';
        const list = document.createElement('div');
        list.className = 'seat-list';
        if (t === 9) {
            table.style.borderColor = '#3498db';
            table.innerHTML = `<div class="table-label" style="color:#3498db"><i class="fa-solid fa-user"></i> โซนเดี่ยว</div>`;
        } else {
            table.innerHTML = `<div class="table-label">โต๊ะกลุ่ม ${t}</div>`;
        }

        for (let s = 1; s <= 5; s++) {
            const seatId = `T${t}-S${s}`;
            const seat = document.createElement('div');
            let isOccupied = false;
            if (t === 9) {
                singleSeatCounter++;
                if (singleSeatCounter <= roomData.singleUsed) isOccupied = true;
            } else {
                groupSeatCounter++;
                if (groupSeatCounter <= groupUsedLimit) isOccupied = true;
            }

            if (isOccupied) {
                seat.className = 'seat occupied'; seat.innerText = 'X';
            } else {
                const isSelected = selectedSeats.includes(seatId);
                seat.className = `seat available ${isSelected ? 'selected' : ''}`;
                seat.innerText = s;
                seat.onclick = () => toggleSeat(seat, seatId);
            }
            list.appendChild(seat);
        }
        table.appendChild(list);
        grid.appendChild(table);
    }
}

function toggleSeat(el, id) {
    const navBtn = document.getElementById('startNavBtn');
    if (el.classList.contains('selected')) {
        el.classList.remove('selected');
        selectedSeats = selectedSeats.filter(s => s !== id);
        if (selectedSeats.length === 0) { isUserSelecting = false; navBtn.disabled = true; }
    } else {
        el.classList.add('selected');
        selectedSeats.push(id);
        isUserSelecting = true;
        navBtn.disabled = false;
    }
    const display = document.getElementById('seatSelectionDisplay');
    const label = document.getElementById('selectedSeatLabel');
    if (selectedSeats.length > 0) {
        display.style.display = 'block';
        label.innerText = selectedSeats.join(', ');
    } else {
        display.style.display = 'none';
    }
}

// 4. ระบบนำทาง
function createHeadingIcon() {
    return L.divIcon({
        html: '<i class="fa-solid fa-location-arrow" style="color: #ff6b00; font-size: 24px; transform: rotate(-45deg); text-shadow: 0 0 5px white;"></i>',
        className: 'user-heading-marker',
        iconSize: [30, 30],
        iconAnchor: [15, 15]
    });
}

function updateRouting(uLat, uLng, targetLat, targetLng) {
    if (routingControl) {
        routingControl.setWaypoints([L.latLng(uLat, uLng), L.latLng(targetLat, targetLng)]);
    } else {
        routingControl = L.Routing.control({
            waypoints: [L.latLng(uLat, uLng), L.latLng(targetLat, targetLng)],
            lineOptions: { styles: [{ color: '#3498db', weight: 7, opacity: 0.9 }] },
            addWaypoints: false, draggableWaypoints: false, fitSelectedRoutes: true, show: false,
            createMarker: function () { return null; }
        }).addTo(map);

        routingControl.on('routesfound', function (e) {
            const summary = e.routes[0].summary;
            const distanceMeters = summary.totalDistance; // ระยะทางจริงเป็นเมตร
            let finalMinutes = 0;

            if (travelMode === 'motorcycle') {
                /**
                 * สูตร: 2200 เมตร / 7 นาที 
                 * ความเร็วที่ต้องการคือประมาณ 19 km/h (เหมาะกับใน มน.)
                 * หารด้วย 314 เพื่อให้ 2.2 กม. ได้ประมาณ 7 นาที
                 */
                finalMinutes = Math.ceil(distanceMeters / 314);
            } else {
                /**
                 * เดิน: 2200 เมตร / 80 (ความเร็วเดินมาตรฐาน 4.8 km/h)
                 * จะได้ประมาณ 27-28 นาที สำหรับ 2.2 กม.
                 */
                finalMinutes = Math.ceil(distanceMeters / 80);
            }

            const distanceText = distanceMeters < 1000
                ? Math.round(distanceMeters) + " เมตร"
                : (distanceMeters / 1000).toFixed(1) + " กม.";

            if (Swal.isVisible()) {
                setTimeout(() => {
                    Swal.close();
                    document.getElementById('navPanel').style.display = 'flex';
                    document.getElementById('etaTime').innerText = finalMinutes + " นาที";
                    document.getElementById('distText').innerText = distanceText;
                }, 1500);
            } else {
                document.getElementById('etaTime').innerText = finalMinutes + " นาที";
                document.getElementById('distText').innerText = distanceText;
            }
        });
    }
}

function startNavigation(targetLat, targetLng) {
    if (!navigator.geolocation) return;

    isNavigating = true; // หยุดสถานะเพิ่มลดคนเมื่อเริ่มนำทาง

    Swal.fire({
        title: 'กำลังคำนวณเส้นทาง',
        html: 'ระบบกำลังวิเคราะห์เส้นทางที่รวดเร็วที่สุด...',
        allowOutsideClick: false,
        showConfirmButton: false,
        didOpen: () => {
            Swal.showLoading();
        }
    });

    document.getElementById('navDetailsContainer').innerHTML = `
        <div class="mode-selector">
            <button class="mode-btn active" id="btnWalk" onclick="setTravelMode('walking', ${targetLat}, ${targetLng})"><i class="fa-solid fa-walking"></i> เดิน</button>
            <button class="mode-btn" id="btnBike" onclick="setTravelMode('motorcycle', ${targetLat}, ${targetLng})"><i class="fa-solid fa-motorcycle"></i> มอเตอร์ไซค์</button>
        </div>
        <div class="nav-info-row">
            <span class="nav-label-text">เวลาโดยประมาณ:</span> <span id="etaTime" style="font-weight: bold; color: #ff6b00;">คำนวณ...</span>
        </div>
        <div class="nav-info-row">
            <span class="nav-label-text">ระยะทางทั้งหมด:</span> <span id="distText" style="font-weight: bold;">คำนวณ...</span>
        </div>`;

    watchId = navigator.geolocation.watchPosition((position) => {
        const uLat = position.coords.latitude;
        const uLng = position.coords.longitude;
        const heading = position.coords.heading || 0;
        if (userMarker) {
            userMarker.setLatLng([uLat, uLng]);
            const iconEl = document.querySelector('.user-heading-marker i');
            if (iconEl) iconEl.style.transform = `rotate(${heading - 45}deg)`;
        } else {
            userMarker = L.marker([uLat, uLng], { icon: createHeadingIcon() }).addTo(map);
        }
        updateRouting(uLat, uLng, targetLat, targetLng);
    }, null, { enableHighAccuracy: true, maximumAge: 0 });
}

function stopNavigation() {
    isNavigating = false; // กลับมาเพิ่มลดคนได้ตามปกติเมื่อหยุดนำทาง

    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    if (routingControl) { map.removeControl(routingControl); routingControl = null; }
    if (userMarker) { map.removeLayer(userMarker); userMarker = null; }
    document.getElementById('navPanel').style.display = 'none';
    Swal.fire({ title: 'สิ้นสุดการนำทาง', text: 'คุณเดินทางถึงจุดหมายเรียบร้อยแล้ว', icon: 'info', confirmButtonText: 'ตกลง', confirmButtonColor: '#ff5722' });
    map.fitBounds(rooms.map(r => [r.lat, r.lng]), { padding: [50, 50] });
}

document.getElementById('startNavBtn').addEventListener('click', function () {
    const activeName = document.getElementById('roomName').innerText;
    const currentRoom = rooms.find(r => r.name === activeName);
    if (currentRoom) { closeCard(); startNavigation(currentRoom.lat, currentRoom.lng); }
});

function setTravelMode(mode, tLat, tLng) {
    travelMode = mode;
    document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
    if (mode === 'walking') document.getElementById('btnWalk').classList.add('active');
    else document.getElementById('btnBike').classList.add('active');

    if (userMarker) {
        const pos = userMarker.getLatLng();
        updateRouting(pos.lat, pos.lng, tLat, tLng);
    }
}

// 7. IoT Simulation (เพิ่มเงื่อนไขหยุดทำงานเมื่อนำทาง)
function simulateTraffic() {
    if (isUserSelecting || isNavigating) return;

    rooms.forEach(room => {
        let currentTotal = parseInt(room.seats.match(/\d+/)[0]);
        let swing = 0;
        const rand = Math.random();

        if (currentTotal >= 45) {
            swing = -(Math.floor(Math.random() * 15) + 1);
        }
        else if (currentTotal <= 0) {
            swing = Math.floor(Math.random() * 15) + 1;
        }
        else {
            const amount = Math.floor(Math.random() * 12) + 1;
            swing = rand > 0.5 ? amount : -amount;
        }

        if (swing !== 0) {
            room.trend = swing > 0 ? "up" : "down";
            room.isPredicting = true;

            if (document.getElementById('infoCard').classList.contains('active') && document.getElementById('roomName').innerText === room.name) {
                updateUI(room);
            }

            setTimeout(() => {
                room.isPredicting = false;
                let newTotal = currentTotal + swing;
                if (newTotal > 45) newTotal = 45;
                if (newTotal < 0) newTotal = 0;

                if (swing > 0 && room.singleUsed < 5) room.singleUsed += Math.floor(Math.random() * 2);
                if (swing < 0 && room.singleUsed > 0) room.singleUsed -= Math.floor(Math.random() * 2);

                room.seats = `ใช้งานอยู่ ${newTotal}/45`;

                if (newTotal >= 38) { room.status = "ห้องเต็ม"; room.type = "danger"; }
                else if (newTotal >= 20) { room.status = "เริ่มแออัด"; room.type = "warning"; }
                else { room.status = "ว่างมาก"; room.type = "success"; }

                if (document.getElementById('infoCard').classList.contains('active') && document.getElementById('roomName').innerText === room.name) {
                    updateUI(room);
                }
                updateMapMarkers();
            }, 1200);
        }
    });
}

function updateMapMarkers() {
    map.eachLayer((layer) => {
        if (layer instanceof L.Marker && layer.getElement() && !layer.getElement().classList.contains('user-heading-marker')) {
            const latLng = layer.getLatLng();
            const room = rooms.find(r => r.lat === latLng.lat && r.lng === latLng.lng);
            if (room) { layer.setIcon(createStatusIcon(room.type)); }
        }
    });
}

function updateUI(room) {
    const badge = document.getElementById('statusBadge');

    let advice = "";
    if (room.type === "success") advice = "🟢 เหมาะสำหรับการอ่านหนังสือและใช้สมาธิ";
    else if (room.type === "warning") advice = "🟡 มีเสียงบ้างเล็กน้อย เหมาะสำหรับทำงานกลุ่ม";
    else advice = "🔴 หนาแน่นมาก อาจหาที่นั่งลำบากในขณะนี้";

    let trendIconContent = "";
    if (room.isPredicting) {
        trendIconContent = room.trend === "up"
            ? '<i class="fa-solid fa-arrow-trend-up fade-trend" style="color:#e74c3c"></i>'
            : '<i class="fa-solid fa-arrow-trend-down fade-trend" style="color:#2ecc71"></i>';
    }

    badge.className = `status-badge bg-${room.type}`;
    badge.style.width = "";
    badge.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
            <div style="display:flex; align-items:center; gap:8px;">
                <span>${room.status} (${room.seats})</span>
                <div class="trend-placeholder" style="margin:0; width:25px; height:25px;">${trendIconContent}</div>
            </div>
            <div class="sensor-tag">
                <div class="live-dot"></div>
                <span>IoT Live</span>
            </div>
        </div>
    `;

    const amenitiesBox = document.querySelector('.amenities');
    if (amenitiesBox) {
        const oldAdvice = document.getElementById('separateAdvice');
        if (oldAdvice) oldAdvice.remove();

        const adviceDiv = document.createElement('div');
        adviceDiv.id = 'separateAdvice';
        adviceDiv.style.width = "100%";
        adviceDiv.style.marginBottom = "10px";
        adviceDiv.style.padding = "5px 0";
        adviceDiv.style.fontSize = "14px";
        adviceDiv.style.color = "#333";
        adviceDiv.style.fontWeight = "600";
        adviceDiv.innerHTML = advice;

        amenitiesBox.parentNode.insertBefore(adviceDiv, amenitiesBox);
    }

    renderSeatingGrid(room);
}

rooms.forEach(room => {
    const marker = L.marker([room.lat, room.lng], { icon: createStatusIcon(room.type) }).addTo(map);
    marker.on('click', () => {
        selectedSeats = [];
        document.getElementById('seatSelectionDisplay').style.display = 'none';
        document.getElementById('startNavBtn').disabled = true;
        document.getElementById('roomName').innerText = room.name;
        document.getElementById('roomLocation').innerText = room.desc;
        updateUI(room);
        document.getElementById('infoCard').classList.add('active');
        map.flyTo([room.lat, room.lng], 17);
    });
});

map.fitBounds(rooms.map(r => [r.lat, r.lng]), { padding: [50, 50] });
function closeCard() {
    document.getElementById('infoCard').classList.remove('active');
    isUserSelecting = false;
}
setInterval(simulateTraffic, 5000);