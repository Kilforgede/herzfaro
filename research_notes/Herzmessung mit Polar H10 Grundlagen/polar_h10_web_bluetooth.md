# Polar H10 over Web Bluetooth: technical fact sheet (state: 5 December 2026)

Claim labels used throughout:
**[OFFICIAL]** = confirmed by official documentation/specification/vendor source code that I opened.
**[CODE]** = confirmed by working open-source code (or its protocol notes) that I opened.
**[DEV]** = reported by developers only (issues, READMEs, blogs); not independently confirmed.
**[UNVERIFIED]** = seen only in a search snippet, a secondary summary, or not confirmed at all.

Most important findings up front (details and sources below):
1. Web Bluetooth GATT works without flags in Chromium browsers on Android, ChromeOS, macOS and Windows; Linux needs a flag; Firefox and Safari (all iOS browsers) have no native support. No alternative browser engine had shipped on iOS by late November 2026.
2. **New risk since H10 firmware 4.0.4 (Dec 2025) / 4.3.2 (18 Nov 2026):** the H10 has a "Secure mode" (encrypted link, pairing required for "protected sensor data"), on by default. Developers report that ECG start over PMD fails or drops the link on unpaired hosts. Behaviour in Chrome was not verified on hardware by any source I found.
3. No official statement exists on whether Chrome for Android keeps delivering GATT notifications with the tab hidden or the screen off. All developer sources tell users to keep the page visible and hold a Screen Wake Lock. This must be tested on real devices.
4. The PMD protocol (ECG 130 Hz, ACC 25–200 Hz) is fully reproducible from Polar's own documents, SDK source and two independent open-source implementations; byte layouts below are copied from those sources.

---

## 1. Web Bluetooth support as of late 2026 (browsers, OS, requirements)

### Takeaway
GATT communication is shipped in Chrome/Edge/Opera/Samsung Internet on Android and in Chrome/Edge on ChromeOS, macOS and Windows 10+; Linux still needs `chrome://flags/#enable-experimental-web-platform-features`. `getDevices()` and `watchAdvertisements()` (needed for silent reconnect to a previously granted device) are still behind that same flag, so every new page session needs a user gesture and the device chooser.

### Cited Findings
- **[OFFICIAL]** "In Android, Chrome OS, Mac and Windows, the GATT Communication API is shipped without any flag." "Linux is partially implemented and not supported. The `chrome://flags/#enable-experimental-web-platform-features` flag must be enabled." — [WebBluetoothCG implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** Platform minimums: Android 6.0+, OS X Yosemite+, Windows 10 version 1703/1706 (Creators Update, Chrome 70+), Linux kernel 3.19+ with BlueZ 5.41+. — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** "The `getDevices()` and `watchAdvertisements()` APIs are behind the `chrome://flags/#enable-experimental-web-platform-features` flag." Table: `getDevices()` 83 (flag) on all platforms; `watchAdvertisements()` 85 (flag) on Android, Mac, Windows only; Persistent Device Permissions 83 (flag `#enable-web-bluetooth-new-permissions-backend`); `permissions.request()/query()/revoke()` empty (not implemented). — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** MDN browser-compat-data agrees: `Bluetooth.getDevices` and `BluetoothDevice.watchAdvertisements` = Chrome 85 with flag `#enable-experimental-web-platform-features`; `Bluetooth` = Chrome 56 (macOS only until 70; "Linux support is not enabled by default"), Chrome Android 56; Firefox `false`; Safari `false`; `webview_android` `false`. — [mdn/browser-compat-data api/Bluetooth.json](https://github.com/mdn/browser-compat-data/blob/main/api/Bluetooth.json), [api/BluetoothDevice.json](https://github.com/mdn/browser-compat-data/blob/main/api/BluetoothDevice.json)
- **[OFFICIAL]** The Intent to Ship for `getDevices()`/`watchAdvertisements()` was posted 22 June 2020; the thread shows open API-owner questions and no LGTMs in the part I could read. — [blink-dev Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/lqCQ63CTKEQ)
- **[OFFICIAL]** caniuse (StatCounter data for November 2026, 78.78 % global): Chrome supported 56–161; Edge 79–158; Opera 43–140; Chrome for Android 158; Samsung Internet 6.2–31; Opera Mobile 80; UC Browser 15.5; Firefox (desktop and Android) not supported through 164; Safari not supported through 27.3; Safari on iOS not supported through 27.2. — [caniuse.com/web-bluetooth](https://caniuse.com/web-bluetooth)
- **Conflict:** caniuse lists "Android Browser (WebView) supported in 158", but MDN compat data says `webview_android: false` and the implementation-status doc says "Android WebView: Will be supported in the future". Treat in-app browsers/WebViews as unsupported. — [caniuse](https://caniuse.com/web-bluetooth); contradicted by [BCD Bluetooth.json](https://github.com/mdn/browser-compat-data/blob/main/api/Bluetooth.json) and [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** Samsung Internet: GATT API shipped without flag since v6.4. Opera: "Supported but not working on latest versions on desktop"; works on Android since v46. Vivaldi: same desktop issue, works on Android. Edge: supported from 79. — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** Firefox: "Not supported and no plan to support it in the near future". Safari: "Not supported and no plan to support it in the near future" (WebKit bug 101034). iOS Chromium: "Uses the web exposed APIs as provided by the WKWebView, no implementation planned in the Chromium codebase." — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** Requirements: "The Web Bluetooth API can only be used in a secure context." Permissions-Policy directive `bluetooth`, default allowlist `self` (cross-origin iframes need both the header and `allow`). The permission prompt appears on `requestDevice()` and "the owning global object must also have transient activation". MDN page marked Experimental / Limited availability, last modified 27 May 2025. — [MDN Web Bluetooth API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API)
- **[OFFICIAL]** "discovering Bluetooth devices with `navigator.bluetooth.requestDevice` must be triggered by a user gesture"; services not in `filters` must be listed in `optionalServices` or "you'll get an error later when trying to access them"; GATT attributes "are invalidated when a device disconnects"; an "Automatic Reconnect" sample uses exponential backoff. "A subset of the Web Bluetooth API is available in ChromeOS, Chrome for Android 6.0, Mac (Chrome 56) and Windows 10 (Chrome 70)." The article carries no update date. — [developer.chrome.com Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth)
- **[OFFICIAL]** The interfaces are `[Exposed=Window, SecureContext]`, i.e. not available in workers or service workers. Spec header: "Draft Community Group Report, 3 June 2026" (webbluetoothcg.github.io now redirects to bluetooth.spec.whatwg.org). — [Web Bluetooth specification](https://bluetooth.spec.whatwg.org/)
- **[OFFICIAL]** "Some Bluetooth GATT operations can't be run in parallel yet." — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** "On-demand device pairing" is ticked only for Android and Mac (empty for ChromeOS, Linux, Windows). — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[CODE]** For the H10: the device advertises the Heart Rate service, so a chooser filter on `180D` finds it; PMD, PSFTP, battery and DIS must be in `optionalServices`. The DIS serial-number characteristic (`0x2A25`) "is on the Web Bluetooth blocklist, so no browser can read it". — [fstanis/polar-h10-web PROTOCOL.md](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)

### Inferences
- Because `getDevices()` is flag-gated, a page reload (or tab discard) cannot silently re-attach to the strap; the user must tap and pick the device again. Within one page session, `device.gatt.connect()` can be retried on `gattserverdisconnected` without a new gesture (Chrome's reconnect sample).
- MDN shows a `navigator.permissions.query({name: "bluetooth"})` example, but the implementation-status table lists `permissions.query()` as not implemented in Chrome; do not rely on it.
- Serialise all GATT calls (one promise chain) because parallel operations can fail.

### Gaps
- I could not open chromestatus.com entries (JS-rendered); the flag status for `getDevices()` rests on the implementation-status doc and MDN compat data, both of which may lag.
- Mozilla's and WebKit's formal standards-position pages were not opened; the "no plan" wording is from the CG status doc.

---

## 2. Background, hidden tab, screen-off and PWA behaviour

### Takeaway
There is no official documentation of what happens to a Web Bluetooth GATT connection in Chrome for Android when the tab is hidden or the screen turns off. The specification only requires scans to stop when the page is hidden; every developer source found says "keep the page visible and the screen on". Treat overnight recording with the screen off as unsupported until proven on test devices.

### Cited Findings
- **[OFFICIAL]** The spec's visibility rule concerns only scanning: "If visibilityState is not 'visible', then abort all active watchAdvertisements operations". Scanning also stops when the document is no longer fully active. No rule requires closing GATT connections on hide; the UA disconnects on garbage collection of the connection. — [Web Bluetooth specification §5.2](https://bluetooth.spec.whatwg.org/)
- **[OFFICIAL, source code]** Chrome for Android contains `BluetoothNotificationManager`: "Creates and destroys the Web Bluetooth notification when a website is either connected to a Bluetooth device or scanning for nearby Bluetooth devices" (ongoing notification, `setOngoing(true)`; service `BluetoothNotificationService` declared in the manifest with `exported="false"`). I found no `startForeground` call in the two files opened. — [chromium BluetoothNotificationManager.java](https://github.com/chromium/chromium/blob/main/chrome/browser/bluetooth/android/java/src/org/chromium/chrome/browser/bluetooth/BluetoothNotificationManager.java), [AndroidManifest.xml](https://github.com/chromium/chromium/blob/main/chrome/android/java/AndroidManifest.xml)
- **[OFFICIAL]** Timer throttling (Chrome 88, Jan 2021): hidden pages have timers checked once per second; "intensive throttling" (once per minute) applies when the page has been hidden more than five minutes, the timer chain count is 5 or more, the page has been silent for 30 s and WebRTC is not in use. Audible audio counts as activity for 30 s; "a silent audio track does not". The article does not mention Android. — [Chrome: heavy throttling of chained JS timers](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)
- **[OFFICIAL]** Desktop Energy Saver freezing (Chrome 133, Feb 2025): CPU-intensive tabs hidden and silent more than five minutes are frozen, *except* pages that control an external device "via Web USB, Web Bluetooth, Web HID, or Web Serial", hold a Web Lock or a blocking IndexedDB connection, or do audio/video conferencing. No statement about Android. — [Chrome: freezing on Energy Saver](https://developer.chrome.com/blog/freezing-on-energy-saver)
- **[OFFICIAL]** Page Lifecycle: in the frozen state "JavaScript timers and fetch callbacks don't run"; listed discard-avoidance signals are audio, WebRTC, title/favicon updates, alerts, push notifications. Bluetooth is not mentioned. Updated 16 Oct 2026. — [Page Lifecycle API](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
- **[OFFICIAL]** Screen Wake Lock: Chrome 84+ (Android mirrors), Firefox 126+, Safari 16.4+; in iOS home-screen web apps only from 18.4. Secure context required. The lock "can be released by the system ... if the battery power is too low or the document is not active or visible"; re-acquire on `visibilitychange`. Requests can be rejected in power-save mode. Permissions-Policy `screen-wake-lock`, default `self`. — [MDN Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API), [BCD WakeLock.json](https://github.com/mdn/browser-compat-data/blob/main/api/WakeLock.json)
- **[DEV]** h10-logger (Web Bluetooth H10 recorder for Chrome on Android, Oct 2026): tells users to keep the screen on and Chrome in the foreground; "Android may pause Bluetooth for a background tab"; holds a screen wake lock; writes samples to storage every 4 s; on stream stop it alerts, retries up to 3 times 10 s apart and reconnects after a dropout, logging the gap. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger)
- **[CODE notes]** "Web Bluetooth requires HTTPS + a user gesture for the chooser, gives no MTU visibility, and no background operation (the tab must stay open)." — [polar-h10-web PROTOCOL.md §7](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[DEV, untested]** A fitness web app issue (4 Nov 2026) states that on "mobile Chromium" GATT notifications stall when the screen locks or the tab backgrounds, and adds a Screen Wake Lock; no logs or device data are shown. Another project states "the page must be open and visible" without a test. A third lists Chrome's background handling of notifications as "unverified". — [arii/hrm #9808](https://github.com/arii/hrm/issues/9808), [proappstore-online/platform #634](https://github.com/proappstore-online/platform/issues/634), [Jdubz/blinky_time #196](https://github.com/Jdubz/blinky_time/issues/196)
- **[DEV]** Even a native Android app using the Polar SDK for overnight ECG+RR streaming saw 1–2 h gaps per night, reduced to about 17 minutes after SDK upgrade, cleanup-before-reconnect and MTU 70; a Polar contributor called it "HW (H10 + chest strap) and environmental conditions related" (dry skin, strap fit, body blocking the radio path) and suggested the on-device exercise recording for overnight use. — [polar-ble-sdk #595](https://github.com/polarofficial/polar-ble-sdk/issues/595)

### Inferences
- The connection itself lives in Chrome's browser process, but the notification handlers run in the page's renderer; if Android or Chrome suspends the renderer, data is lost because Heart Rate notifications carry no timestamp and are not buffered by the sensor (HRS spec, section 3). A design that relies on the screen staying on (wake lock, dimmed UI, phone on charger) is the only approach supported by evidence.
- Notification handlers are event-driven, so timer throttling alone does not stop them; but any watchdog built on `setInterval` will be delayed up to one minute in a long-hidden tab.
- The audio-playback trick is plausible for avoiding timer throttling (audible audio only) but no source shows that it keeps Web Bluetooth alive with the screen off; its reliability is unverified.
- An installed PWA is the same renderer with the same lifecycle; nothing found suggests it gets extra background rights.

### Gaps
- No Chromium bug or doc was found that states the behaviour of GATT notifications in Chrome for Android when hidden, locked or in Doze. Android Doze/app-standby interaction was not researched from primary Android docs.
- Whether the Chrome Android Bluetooth notification service prevents process freezing is unknown.

---

## 3. Standard GATT services on the H10 (Heart Rate, Battery, Device Information)

### Takeaway
Heart Rate Measurement (0x2A37) is a flags byte followed by HR (uint8 or uint16 LE), optional energy (uint16 LE) and zero or more RR values (uint16 LE, unit 1/1024 s, oldest first). It is notified about once per second and has no timestamp.

### Cited Findings
- **[OFFICIAL]** Flags: bit 0 HR format (0 = UINT8, 1 = UINT16; may change during a connection); bit 1 sensor-contact status; bit 2 sensor-contact supported (static during a connection); bit 3 Energy Expended present; bit 4 RR-Interval present. Energy Expended is UINT16 in kJ (stays at 0xFFFF when saturated). With a 23-octet ATT_MTU a notification fits 9 RR values (UINT8 HR, no energy), 8 (UINT8 + energy or UINT16 without), or 7 (UINT16 + energy); overflow values "should be included in the next available Heart Rate Measurement characteristic", and a full sensor buffer "may discard the oldest RR-Interval values". Notification typically about once per second, interval set by the server. Because there is no timestamp, a measurement is discarded if it cannot be sent. Spec V10r00, 2011-07-12. — [Bluetooth SIG Heart Rate Service 1.0](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html)
- **[OFFICIAL, source code]** Polar's own parser: `hrFormat = data[0] & 0x01`; `sensorContact = (data[0] & 0x06) >> 1 == 0x03`; `contactSupported = data[0] & 0x04`; `energyExpended = (data[0] & 0x08) >> 3`; `rrPresent = (data[0] & 0x10) >> 4`; offset = hrFormat + 2; energy 2 bytes LE; then RR pairs LE to end of packet; `rrMs = round(raw / 1024 * 1000)`; "The interval with index 0 is older then the interval with index 1." UUIDs: service `0000180D-…`, measurement `00002a37-…`, body sensor location `00002a38-…`. The unit is attributed to "chapter 3.113.2 of the GATT Specification Supplement v8". — [polar-ble-sdk BleHrClient.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/BleHrClient.kt)
- **[CODE]** Same layout in Python (bleakheart `_decode`) and in polar-h10-web. — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py), [PROTOCOL.md §2](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[OFFICIAL]** H10 via SDK: "Heart rate as beats per minute and RR Interval in ms. Sample rate 1Hz." — [PolarH10.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarH10.md)
- **[CODE]** Battery Level `0x2A19` (service `0x180F`): one byte, percent 0–100, read/notify. Device Information `0x180A`: model `0x2A24`, manufacturer `0x2A29`, hardware rev `0x2A27`, firmware rev `0x2A26`, software rev `0x2A28` as UTF-8 strings; System ID `0x2A23` binary. — [PROTOCOL.md §2](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md), [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)
- **Conflict on sensor contact:** bleakheart notes "Polar H10 does not support contact bit or energy expenditure"; a Polar SDK contributor says contact status "is not supported in H10 HRS notifications"; but the reporter of the same issue observed the contact-supported bit present in normal operation and cleared after writing PMD start commands. — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py), [polar-ble-sdk #691](https://github.com/polarofficial/polar-ble-sdk/issues/691)

### Inferences
- Do not hard-code offsets: always parse from the flags byte, since bit 0 and bit 4 can change between notifications.
- Treat the sensor-contact bits as unreliable on the H10; detect "strap off" from missing RR values/implausible HR instead.

### Gaps
- The HRS HTML spec I opened does not itself state the 1/1024 s resolution; that comes from the GATT Specification Supplement (not opened) and from Polar's source.

---

## 4. Polar Measurement Data (PMD) service: ECG and accelerometer

### Takeaway
UUIDs verified: service `FB005C80-02E7-F387-1CAD-8ACD2D8DF0C8`, control point `FB005C81-…`, data `FB005C82-…`. ECG is started by writing `02 00 00 01 82 00 01 01 0E 00` to the control point; frames have a 10-byte header (type, 64-bit ns timestamp since 2000-01-01, frame type) followed by 3-byte signed little-endian microvolt samples.

### Cited Findings
**UUIDs and characteristics**
- **[OFFICIAL]** PMD Service `FB005C80-02E7-F387-1CAD-8ACD2D8DF0C8`; PMD Control Point `FB005C81-02E7-F387-1CAD-8ACD2D8DF0C8` (Read, Write, Indicate); PMD Data MTU Characteristic `FB005C82-02E7-F387-1CAD-8ACD2D8DF0C8` (Notify). Security permission listed as "None". — [Polar_Measurement_Data_Specification.pdf (repo tag 4.0.0; last changed Feb 2021, removed from master)](https://github.com/polarofficial/polar-ble-sdk/blob/4.0.0/technical_documentation/Polar_Measurement_Data_Specification.pdf)
- **[OFFICIAL, source code]** Same three UUIDs in `BlePMDClient.kt` (`PMD_SERVICE`, `PMD_CP`, `PMD_DATA`). SDK release 9.0.0 dated 26 Nov 2026. — [BlePMDClient.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/pmd/BlePMDClient.kt)
- **Note:** the current `online_measurement.pdf` (Version 1.0, August 2024) prints the service UUID with the last character missing ("…8ACD2D8DF0C"); it also carries the disclaimer "This is not any kind of official specification". — [online_measurement.pdf](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf)

**Setup sequence and feature read**
- **[CODE]** "enable notifications on the control point, read the control point once (returns the feature bitmask), enable notifications on the data characteristic. Only then write control-point commands (write-with-response)." Feature read: `data[1]` bit 0 = ECG, bit 2 = ACC; "The real H10 answers `0F 05 00 …`". — [PROTOCOL.md §3](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[CODE]** bleakheart checks `data[0] == 0x0F` on the read and decodes `data[1]` as a bitmask over `['ECG','PPG','ACC','PPI','rfu','GYRO','MAG','rfu','rfu','SDK']`. — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)

**Control-point commands**
- **[OFFICIAL]** Opcodes: Get measurement settings = 1, Request measurement start = 2, Request measurement stop = 3. Measurement types: ECG 0, PPG 1, ACC 2, PPI 3, GYRO 5, MAGNETOMETER 6, SDK mode 9. Request byte = (recordingType << 7) | measurementType, recording type Online = 0. — [online_measurement.pdf](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf)
- **[OFFICIAL]** Settings types: 0 sample rate (uint16), 1 resolution (uint16), 2 range (uint16), 4 number of channels (uint8), 5 conversion factor (4-byte IEEE-754 float). — [online_measurement.pdf Table 5](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf)
- **[CODE]** Get settings: `[0x01][type]` (ECG `01 00`, ACC `01 02`). Start: `[0x02][type][settings TLV…]` where each TLV is `[settingType][count][value × count]` little-endian; in a start request count = 1. Stop: `[0x03][type]` (ECG `03 00`, ACC `03 02`). — [PROTOCOL.md §3.2–3.3](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md), [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)
- **[CODE]** ECG start bytes: `[0x02, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0E, 0x00]` (130 Hz, 14-bit). — [CardioTrace README](https://github.com/matcasti/CardioTrace), TLV part `00 01 82 00 01 01 0E 00` also in [PROTOCOL.md §3.3](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[DEV]** An ECG start without the settings TLVs is malformed and produces no ECG; the fix was to append sample rate 130 (0x0082) and resolution 14 (0x000E). The H10 does not support PPI over PMD (Polar contributor: "It does not support PPI"). — [polar-ble-sdk #691](https://github.com/polarofficial/polar-ble-sdk/issues/691)
- **[CODE]** ACC start uses the same scheme with sample rate, resolution 16 and range; bleakheart's defaults are 200 Hz, 16 bit, range 2 (g). Following its encoder this yields `02 02 00 01 C8 00 01 01 10 00 02 01 02 00` (derived by me from the code, not copied from a trace). — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)
- **[OFFICIAL]** H10 options: ECG "in µV with sample rate 130Hz"; ACC "sample rates of 25Hz, 50Hz, 100Hz and 200Hz and range of 2G, 4G and 8G. Axis specific acceleration data in mG." — [PolarH10.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarH10.md)
- **[OFFICIAL, source code]** Control-point response: `data[0] = 0xF0`, `data[1]` opcode, `data[2]` measurement type, `data[3]` status, `data[4]` "more" flag, parameters from `data[5]`. Status codes: 0 SUCCESS, 1 INVALID_OP_CODE, 2 INVALID_MEASUREMENT_TYPE, 3 NOT_SUPPORTED, 4 INVALID_LENGTH, 5 INVALID_PARAMETER, 6 ALREADY_IN_STATE, 7 INVALID_RESOLUTION, 8 INVALID_SAMPLE_RATE, 9 INVALID_RANGE, 10 INVALID_MTU, 11 INVALID_NUMBER_OF_CHANNELS, 12 INVALID_STATE, 13 DEVICE_IN_CHARGER, 14 DISK_FULL. — [PmdControlPointResponse.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/pmd/PmdControlPointResponse.kt)
- **[CODE]** A control-point notification whose first byte is not `0xF0` is device-initiated; `0x01` = ONLINE_MEASUREMENT_STOPPED. H10 firmware rejects SDK-mode opcodes 4–6 (SDK mode is a Verity Sense feature); "ACC 200 Hz / 8 G streams without it". — [PROTOCOL.md §3.2, §7](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)

**Data frame**
- **[OFFICIAL]** Layout: `data[0]` measurement type; `data[1]…data[8]` timestamp; `data[9]` frame type; `data[10]…` samples. Frame type = `data[9] & 0x7F`, compressed (delta) flag = `data[9] & 0x80`, measurement type = `data[0] & 0x3F`. "epoch year for timestamps is 2000 January 1st 00:00:00 UTC, value in nanoseconds". — [online_measurement.pdf §4](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf)
- **[OFFICIAL]** ECG frame type 0: 3 bytes per sample, "24-bit signed value (µV)". ACC frame types: 0 = x, y, z 8-bit; 1 = x, y, z 16-bit signed (mG), 6 bytes per sample; 2 = 24-bit; 128 = delta frame. — [online_measurement.pdf Tables 7–10](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf), [Polar_Measurement_Data_Specification.pdf](https://github.com/polarofficial/polar-ble-sdk/blob/4.0.0/technical_documentation/Polar_Measurement_Data_Specification.pdf)
- **[OFFICIAL, source code]** SDK parser: frame shorter than 10 bytes is an error; timestamp = unsigned 64-bit from bytes 1–8; ECG type 0 content length must be a non-zero multiple of 3, each sample `convertArrayToSignedInt(…, 3)` microvolts. — [PmdDataFrame.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/pmd/PmdDataFrame.kt), [EcgData.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/pmd/model/EcgData.kt)
- **[CODE]** H10 in practice: ECG frames are frame type `0x00`, little-endian signed 3-byte samples from offset 10; ACC frames are frame type `0x01`, three signed 16-bit LE values (x, y, z in mg) per 6 bytes. — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)
- **[OFFICIAL, source code]** The frame timestamp belongs to the **last** sample. Per-sample times: delta = 1e9/sampleRate for the first frame, otherwise (frameTs − prevFrameTs)/n; sample i = prevFrameTs + delta·(i+1), last sample = frameTs. — [PmdTimeStampUtils.kt](https://github.com/polarofficial/polar-ble-sdk/blob/master/sources/Android/android-communications/library/src/main/java/com/polar/androidcommunications/api/ble/model/gatt/client/pmd/model/PmdTimeStampUtils.kt)
- **[OFFICIAL]** Delta frames (not used by H10 ECG; possible for ACC on other devices): reference sample of channels × ceil(resolution/8) bytes, then blocks of `[delta size in bits][sample count]` plus packed deltas; worked Verity Sense example in the 2021 spec. — [Polar_Measurement_Data_Specification.pdf](https://github.com/polarofficial/polar-ble-sdk/blob/4.0.0/technical_documentation/Polar_Measurement_Data_Specification.pdf)

**ECG signal properties, timestamps, MTU, concurrency**
- **[OFFICIAL]** H10 ECG: single-lead; input impedance 2 MΩ and bandwidth 0.7–40 Hz (moistened ProStrap); dynamic input range ±20 000 µV; "Sample rate = 130 Hz ± 2 % (Tamb = +20 … +40 °C)", ±5 % from −20 to +70 °C; "Accurate timestamps of samples available". — [H10_ECG_Explained.docx](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/H10_ECG_Explained.docx)
- **[OFFICIAL]** H10/H9 clock "resets back to default time when the sensor shutdowns" (within a minute off the strap without a connection); default is 2019-01-01T00:00:00Z = 599616000000000000 ns. Offset from the 2000 epoch to the Unix epoch is 946684800000000000 ns. — [TimeSystemExplained.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/TimeSystemExplained.md)
- **[CODE]** bleakheart ignores the absolute sensor time and aligns with one offset computed at the first frame (`time_ns() − timestamp`). polar-h10-web: the H10 answers GET_LOCAL_TIME with 201 NOT_IMPLEMENTED; "the device clock can be set, never read" (set via PSFTP SET_LOCAL_TIME). — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py), [PROTOCOL.md §5, §7](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[CODE]** "Web Bluetooth does not expose the negotiated ATT MTU." The device defines error 10 "connection MTU is not matching the device required MTU". — [PROTOCOL.md §4.4](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md), [Polar_Measurement_Data_Specification.pdf](https://github.com/polarofficial/polar-ble-sdk/blob/4.0.0/technical_documentation/Polar_Measurement_Data_Specification.pdf)
- **[DEV]** h10-logger records ECG (130 Hz), ACC (25–200 Hz), RR and HR in one session in Chrome on Android, i.e. HR service and both PMD streams run together. It also states the strap streams ECG/ACC to only one app at a time. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger)
- **[OFFICIAL]** "Streaming of ECG and ACC data shall always be terminated by the phone application. If this is not done, H10 stays on until battery is removed or empty." — [KnownIssues.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/KnownIssues.md)

**Open-source web projects reading H10 ECG/ACC via Web Bluetooth**
| Project | What | Licence (GitHub API) | Last push |
|---|---|---|---|
| [fstanis/polar-h10-web](https://github.com/fstanis/polar-h10-web) | TypeScript library: HR/RR, ECG, ACC, internal recording via PSFTP; PROTOCOL.md; demo site | "NOASSERTION" (ships Polar_SDK_License.txt; hand-port of Polar SDK) | 2026-07-18 |
| [matcasti/CardioTrace](https://github.com/matcasti/CardioTrace) | Single-page HRV app, RR + 130 Hz ECG, IndexedDB, file import | MIT | 2026-12-01 |
| [arigatodon/pulso](https://github.com/arigatodon/pulso) | Single HTML file: pulse, live ECG, HRV | MIT | 2026-09-28 |
| [cjs30/FingerPulseLatency](https://github.com/cjs30/FingerPulseLatency) | HTML/JS: H10 ECG R-wave vs Verity Sense PPG | GPL-3.0 | 2023-12-15 |
| [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger) | ECG + ACC + RR + HR logger for Chrome on Android | none stated | 2026-10-03 |
| [bielrodrigues2406/openPulse](https://github.com/bielrodrigues2406/openPulse) | TypeScript; 130 Hz ECG, RR, 200 Hz ACC | none stated | 2026-10-17 |
| [janjan36/ekg](https://github.com/janjan36/ekg) | "ekg with polar h10 and bluefy" | none stated | 2026-10-06 |
Non-web references: [fsmeraldi/bleakheart](https://github.com/fsmeraldi/bleakheart) (Python, MPL-2.0, pushed 2025-10-19); Polar SDK itself under the [Polar SDK License](https://github.com/polarofficial/polar-ble-sdk/blob/master/Polar_SDK_License.txt) (use, copy and modify permitted with licence notice, including commercial use). All licence fields are **[OFFICIAL]** GitHub repository metadata; repositories without a licence are not reusable by default.

### Inferences
- A 14-bit ECG sample fits in int16 (range ±20 000 µV), so storage can use 2 bytes per sample.
- Because sample rate tolerance is ±2 %, beat times must be derived from frame timestamps (interpolated as in the SDK), not from "sample index / 130".
- Detect dropped PMD frames by checking that the timestamp difference between frames matches the sample count; there is no sequence counter in the 10-byte header as parsed by the SDK and both open-source decoders (the 2024 PDF mentions an "8-bit ring counter" in prose but its own table does not contain one).
- Always stop streams (`03 00`, `03 02`) before disconnecting, and on `pagehide`, to avoid draining the battery.

### Gaps
- The MTU that Chrome negotiates on Android and the resulting samples per ECG frame were not found in any opened source; frame length must be read dynamically.
- The sequence diagrams in `online_measurement.pdf` are images; their byte values could not be read.

---

## 5. H10 device behaviour (connections, security mode, memory, battery, quirks)

### Takeaway
Current firmware (4.3.2, 18 Nov 2026) enables two simultaneous Bluetooth connections, ANT+, GymLink and "Secure mode" by default. Secure mode is the main new compatibility risk for third-party apps: with it on, "pairing is required to access protected sensor data".

### Cited Findings
- **[OFFICIAL]** "By default, H10 sends heart rate signal via Bluetooth, ANT+ and Polar GymLink (5 kHz)." Settings in Polar Flow: "Heart rate visible to all: On by default"; "ANT+: On by default"; "2 Bluetooth devices: On by default"; "GymLink: On by default"; "Secure mode: On by default. Secure mode requests an encrypted Bluetooth connection ... When Secure mode is on, pairing is required to access protected sensor data. When Secure mode is off, the Bluetooth connection is not encrypted". "If you use the sensor with fitness equipment ... and the connection does not work, try turning Secure mode off." Manual version 4.3 EN 11/2026. — [Polar H10 user manual (PDF)](https://support.polar.com/e_manuals/h10-heart-rate-sensor/polar-h10-user-manual-english/manual.pdf)
- **[OFFICIAL]** Firmware 4.3.2 (18 Nov 2026): "You can now turn the sensor's secure mode on or off in the Flow app." "Secure mode is enabled by default." — [Polar H10 4.3.2 firmware update](https://support.polar.com/en/updates/polar-h10-43-firmware-update)
- **[OFFICIAL]** Firmware 4.0.4 (4 Dec 2025): "BLE connections now support secure pairing"; "Only the person who started the training session can access the recorded training file stored in the sensor's memory"; "2 Bluetooth devices setting is now on by default"; factory reset via Flow. — [Polar H10 firmware update 4.0.4](https://support.polar.com/en/updates/polar-h10-firmware-update-404)
- **Conflict:** an older Polar support article still says the H10 works with "just one at a time" unless "2 receiving BLE devices" is enabled in Polar Beat (firmware 2.1.9+) or "2 Bluetooth devices" in Polar Flow. The manual and the 4.0.4 notes supersede this for updated sensors; sensors with old firmware default to one connection. — [Can I pair H10 with several devices?](https://support.polar.com/en/support/can_i_pair_h10_with_several_devices)
- **[DEV]** Windows 11 + bleak, "latest firmware" (March 2026): writing ECG start to the PMD control point fails with "Protocol Error 0x05: Insufficient Authentication"; maintainers: "encryption is only available after pairing/bonding". Unpaired connect and battery read worked. Issue unresolved. — [hbldh/bleak #1943](https://github.com/hbldh/bleak/issues/1943)
- **[DEV, not tested on hardware by the author]** A web heart app (29 Nov 2026) reports the strap "still closes the link at pmd-ecg-start", falls back to HR-only, and tells users to pair in system Bluetooth settings; it attributes this to "Polar firmware 4.1.10 and later (EU Radio Equipment Directive update)" and calls that "the best-supported explanation, not a confirmed one". — [wademan15/The-Heart-App PR #49](https://github.com/wademan15/The-Heart-App/pull/49)
- **[DEV]** Polar SDK contributors (about Polar 360, June 2025): "pairing from the phone Bluetooth settings isn't currently supported"; devices should be paired through the app. — [polar-ble-sdk #623](https://github.com/polarofficial/polar-ble-sdk/issues/623)
- **[OFFICIAL]** The Web Bluetooth spec lets the UA bond ("The UA MAY attempt to bond with the remote device"), and Chrome implements on-demand pairing only on Android and Mac. — [Web Bluetooth specification](https://bluetooth.spec.whatwg.org/), [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[OFFICIAL]** "Sensor pairing with a Polar or third-party device or app is required after a reset, update, or battery replacement if you are using a firmware version earlier than 3.3.1". — [Polar H10 user manual](https://support.polar.com/e_manuals/h10-heart-rate-sensor/polar-h10-user-manual-english/manual.pdf)
- **[OFFICIAL]** Technical specifications: battery CR 2025, "Battery lifetime: 400 h", operating temperature −10 °C to +50 °C; supported services Bluetooth Heart Rate Service, ANT+ Heart Rate Monitor Profile, GymLink 5 kHz; sensor: accelerometer ("Additional features available only via SDK: Accelerometer data"). Bluetooth and ANT+ do not work in water. "This device is not for medical purposes". — [Polar H10 user manual](https://support.polar.com/e_manuals/h10-heart-rate-sensor/polar-h10-user-manual-english/manual.pdf)
- **[OFFICIAL]** Wearing: "Moisten the electrode area of the strap"; detach the connector after training to save battery. Interference: electrical devices, WLAN base stations and gym equipment can disturb the measurement. — [Polar H10 user manual](https://support.polar.com/e_manuals/h10-heart-rate-sensor/polar-h10-user-manual-english/manual.pdf)
- **[OFFICIAL]** Internal memory: "can store heart rate data of one training session", HR once per second, "up to +30 hours", started in Polar Beat and downloaded while the sensor is worn. — [How long a training session can I record with H10?](https://support.polar.com/en/support/how_long_a_training_session_can_i_record_with_h10)
- **[OFFICIAL]** SDK: "Start and stop of internal recording and request for internal recording status. Recording supports HR with one second sampletime. List, read and remove for stored internal recording (sensor supports only one recording at the time)." — [PolarH10.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarH10.md)
- **[CODE]** PSFTP is reimplemented for the browser in polar-h10-web: service `0000FEEE-…`, MTU characteristic `FB005C51-…`; RFC60 envelope + RFC76 air packets; queries REQUEST_START_RECORDING = 14, STOP = 15, STATUS = 16, SET_LOCAL_TIME = 3; `sample_type` HEART_RATE(1) or RR_INTERVAL(16); file `/<exerciseId>/SAMPLES.BPB` (protobuf `PbExerciseSamples`); starting while a recording is stored fails with error 106; default outbound packet 20 bytes; verified against traces of a real H10 ("firmware 5.0.0; software 3.3.1 and 4.2.0"). — [PROTOCOL.md §4–5](https://github.com/fstanis/polar-h10-web/blob/main/PROTOCOL.md)
- **[OFFICIAL]** "H10 disconnects the BLE connection after 45 seconds timeout when H10 is removed from strap", which cancels reading of a stored recording. — [KnownIssues.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/KnownIssues.md)
- **[OFFICIAL]** A recent privacy note: with two connections enabled "unauthorized devices may connect to the sensor without the user's awareness". — [Polar H10 user manual](https://support.polar.com/e_manuals/h10-heart-rate-sensor/polar-h10-user-manual-english/manual.pdf)

### Inferences
- The app needs an explicit degraded mode: if PMD setup or ECG start fails or the link drops right after the start write, continue with HR/RR only and show guidance (pair the strap, or switch Secure mode off in Polar Flow). Whether the standard Heart Rate service stays readable without pairing in Secure mode is implied (apps "fall back to heart rate only") but not stated by Polar.
- On Android and macOS Chrome may trigger the OS pairing dialog on demand; on Windows the user probably has to pair in system settings first. This is an inference from the implementation-status table and must be tested with firmware 4.3.2.
- Internal RR recording via PSFTP is a possible overnight fallback that needs no live connection, and "RR_INTERVAL(16)" is implemented in open source; but since firmware 4.0.4 restricts the stored file to "the person who started the training session", access from a different client may fail.

### Gaps
- No Polar document states exactly which characteristics Secure mode protects, nor how third-party (SDK or web) clients should pair.
- Accelerometer axis orientation relative to the body: no official diagram found; determine empirically (the axis reading about 1000 mG when held still points along gravity).
- Storage capacity for RR-interval recordings in internal memory is not documented (the 30 h figure is for 1 Hz HR).
- Skin-contact detection behaviour, and static-electricity artefacts from synthetic clothing, are not described in the opened manual sections.

---

## 6. RR timing: origin, resolution, loss handling, beat-time reconstruction

### Takeaway
RR values are computed on the sensor and transmitted in 1/1024 s units (about 0.98 ms steps); Polar does not publish the internal sampling rate used for R-peak detection. Beat times must be rebuilt by cumulative summation, and lost notifications cannot be recovered over the Heart Rate service.

### Cited Findings
- **[OFFICIAL]** Design requirement in Polar's white paper (11 Nov 2019): "Signal processing has to detect QRS complex accurately with sub millisecond resolution from the ECG signal"; earlier work showed "Polar H7 measures 95 % of RR intervals within a 2 millisecond resolution". — [Polar H10 white paper](https://polar.com/img/static/whitepapers/pdf/polar-h10-heart-rate-sensor-white-paper.pdf)
- **[DEV/Polar staff]** Asked whether the H10 samples at 1024 Hz internally, Polar staff answered only that the BLE Heart Rate service provides "RR data for HR BLE client in 1/1024 format" and that the SDK passes it "without any manipulation"; internal rate neither confirmed nor denied. — [polar-ble-sdk #343](https://github.com/polarofficial/polar-ble-sdk/issues/343)
- **[UNVERIFIED]** Several papers' device tables list the H10 at "1000 Hz"; this appeared only in search snippets, not in a Polar document I opened.
- **[OFFICIAL]** RR values that do not fit are carried into the next notification; a full buffer may drop the oldest values; measurements without a connection are discarded. — [Heart Rate Service 1.0](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html)
- **[CODE]** Beat-time reconstruction used by bleakheart: `t_est = arrival_time − sum(rr_list)`, then add each RR in order (oldest first). — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)
- **[DEV]** h10-logger stores RR at the strap's 1/1024 s resolution rather than rounded milliseconds. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger)

### Inferences
- Store the raw uint16 values; convert to ms only for display (rounding each interval to ms adds up to ±0.5 ms per beat).
- Detect loss by comparing the sum of received RR values with elapsed wall-clock time between notifications; a deficit of roughly one or more RR lengths marks a gap. Mark gaps explicitly instead of interpolating.
- When ECG is also streamed, R-peaks detected in the 130 Hz ECG (7.7 ms sample spacing) are coarser than the on-device RR values; use ECG for morphology and artefact review, RR from 0x2A37 for timing.

### Gaps
- Latency between a heartbeat and its RR appearing in a notification is not documented.
- Whether the H10 applies any filtering/plausibility rejection to RR values before sending is not documented by Polar.

---

## 7. Accuracy and validation studies of the Polar H10

### Takeaway
Against ECG/Holter references the H10's RR intervals agree within a few milliseconds at rest and during exercise in healthy adults, and it is repeatedly used as the reference device itself. Evidence in cardiac patients is thinner: good heart-rate agreement and rhythm readability, with caution for paced rhythm and atrial flutter.

### Cited Findings
- **[OFFICIAL, abstract]** Gilgen-Ammann et al. 2019, Eur J Appl Physiol 119:1525–1532; 10 healthy adults, five activities, vs medilog AR12plus Holter with visual ECG inspection: correctly detected RR intervals 99.6 % (H10) vs 94.6 % (Holter) overall; during high-intensity activities 99.4 % vs 89.8 %; correlation r = 0.997. — [PubMed 31004219](https://pubmed.ncbi.nlm.nih.gov/31004219/)
- **[OFFICIAL, abstract]** Schaffarczyk et al. 2022, Sensors 22(17):6536; 25 participants, cycling ramp, H10 vs ECG: RR bias 0.7 to 0.4 ms with limits of agreement 4.3 to −2.8 ms at low intensity and 1.3 to −0.5 ms at high intensity; correlations r > 0.93 during exercise, 0.95 at rest before, 0.86 after; DFA a1 showed bias 0.9–8.6 % with LoA up to 58.1 to −40.9 % at high intensity. — [PubMed 36081005](https://pubmed.ncbi.nlm.nih.gov/36081005/)
- **[OFFICIAL, abstract]** Hinde et al. 2021, Sensors 21(4):1061 (narrative review): "The Polar H10 appears to be the most accurate wearable device when compared to criterion measures and even appears to supersede traditional methods during exercise." — [PubMed 33557190](https://pubmed.ncbi.nlm.nih.gov/33557190/)
- **[OFFICIAL, abstract]** Speer et al. 2020 (16 children, about 4 years): the H10 served as the comparator ("validated against ECG"); H10 relative reliability moderate to good (ICC up to 0.84). — [PubMed 34542492](https://pubmed.ncbi.nlm.nih.gov/34542492/)
- **[OFFICIAL, abstract]** Blalock et al. 2026, Auton Neurosci 266:103447; 43 healthy adults, supine, paced breathing, standing: concordance correlation ≥ 0.99, mean absolute percentage error < 1 %, widest limits of agreement −1.5 to 1.7 ms. — [PubMed 42275859](https://pubmed.ncbi.nlm.nih.gov/42275859/)
- **[OFFICIAL, abstract]** Johansson et al. 2026, Front Physiol; 37 athletes: H10 vs ECG RMSSD mean absolute percentage error 2.16 %. — [PubMed 41574185](https://pubmed.ncbi.nlm.nih.gov/41574185/)
- **[OFFICIAL, abstract]** Chung et al. 2026, Sensors 26(3):855: heart rate vs laboratory ECG, Pearson r > 0.99. — [PubMed 41682372](https://pubmed.ncbi.nlm.nih.gov/41682372/)
- **[OFFICIAL, abstract]** Clinical populations: Yang & Ben-Menachem 2024 (23 surgical patients, 5-min recordings): "substantial agreement between Polar H10 and Holter ECG" for mean RR and HRV indices. Vermunicht et al. 2025 (15 cardiac patients incl. atrial fibrillation and heart failure, 24 h vs Holter): H10 r = 0.94, mean absolute error 3.4 bpm, MAPE 4.9 %. — [PubMed 37831376](https://pubmed.ncbi.nlm.nih.gov/37831376/), [PubMed 40547435](https://pubmed.ncbi.nlm.nih.gov/40547435/)
- **[UNVERIFIED, search summary of abstract and Polar blog]** Skála et al. 2022, Cor et Vasa 64(4):411–422 (54 inpatients, 53 outpatients, 54 controls, 1–2 h H10 ECG): basic rhythm identified vs 12-lead ECG in 51/54 inpatients (94.4 %) and 100 % of outpatients and controls; noise 2.16 %; caution for paced rhythm and atrial flutter. — [Polar blog summary](https://www.polar.com/blog/polar-h10-long-ecg-recordings-feasibility-study/)
- **[OFFICIAL, abstract]** Counter-example outside humans: in cats the H10's HRV agreement with ambulatory ECG was weak. — [PubMed 34820436](https://pubmed.ncbi.nlm.nih.gov/34820436/)
- **[OFFICIAL]** Polar's own validation used 10 subjects (running, cycling, weight training) against three Holter monitors. — [Polar H10 white paper](https://polar.com/img/static/whitepapers/pdf/polar-h10-heart-rate-sensor-white-paper.pdf)

### Inferences
- Reported errors apply to healthy adults with a properly moistened, well-fitted strap; ectopic beats and arrhythmia change what "RR accuracy" means, and derived non-linear metrics degrade faster than mean RR.
- No study found evaluates overnight (sleep) recordings specifically, where dry electrodes are the dominant failure mode per Polar's own contributors (section 2).

### Gaps
- Full texts were not opened; sample-level error rates per activity and any arrhythmia-specific sensitivity/specificity for the H10's single-lead ECG were not found.
- The Skála paper should be read in the original before quoting.

---

## 8. Browser storage, export size, compression and clipboard

### Takeaway
A night of RR data is tens of kilobytes; ECG is about 7.5–11 MB and 200 Hz accelerometer about 35 MB per 8 hours, all well within Chromium quotas. The realistic constraint is not quota but eviction (request `persist()`) and the Android clipboard, which cannot carry megabyte-sized text.

### Cited Findings
- **[OFFICIAL]** Chromium: "an origin can store up to 60% of the total disk size in both persistent and best-effort modes"; Chrome overall uses at most 80 % of disk. Firefox best-effort: the smaller of 10 % of disk or 10 GiB per site group. Safari: around 60 % of disk for browser apps. Eviction under storage pressure is least-recently-used per origin and all-or-nothing; persistent origins are skipped. Safari additionally deletes script-created data after seven days of browser use without user interaction when tracking prevention is on. `persist()`: Firefox prompts; "Safari and most Chromium-based browsers ... automatically approve or deny the request based on the user's history of interaction with the site". Page last modified 5 Jan 2026. — [MDN Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- **[OFFICIAL]** `StorageManager.persist()` Chrome 55+, Firefox 57+, Safari 15.2+; `estimate()` Chrome 61+, Safari 17+; Origin Private File System `getDirectory()` Chrome 86 (Chrome Android 109), Firefox 111, Safari 15.2; `FileSystemSyncAccessHandle` Chrome 102 (Android 109). — [BCD StorageManager.json](https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json), [BCD FileSystemSyncAccessHandle.json](https://github.com/mdn/browser-compat-data/blob/main/api/FileSystemSyncAccessHandle.json)
- **[OFFICIAL]** `CompressionStream` (gzip/deflate): Chrome 80+, Firefox 113+, Safari 16.4+, mirrored on Android. — [BCD CompressionStream.json](https://github.com/mdn/browser-compat-data/blob/main/api/CompressionStream.json)
- **[UNVERIFIED, search snippet of Android reference]** The Binder transaction buffer is "a limited fixed size, currently 1MB, which is shared by all transactions in progress for the process"; a Mozilla bug shows a clipboard write failing with a 1 515 140-byte parcel. — [Android TransactionTooLargeException](https://developer.android.com/reference/android/os/TransactionTooLargeException), [Mozilla bug 2006921](https://bugzilla.mozilla.org/show_bug.cgi?id=2006921)
- **[DEV]** Existing apps flush periodically rather than at the end: h10-logger writes every 4 s; CardioTrace does periodic IndexedDB writes and exports through the Web Share API on iOS. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger), [CardioTrace README](https://github.com/matcasti/CardioTrace)

### Inferences (my arithmetic, 8-hour night)
- RR: about 28 800 beats at 60 bpm × 2 bytes = about 58 kB raw; as Base64 about 77 kB before compression.
- ECG: 130 × 28 800 = 3 744 000 samples; 11.2 MB at 3 bytes (wire format) or 7.5 MB as int16; as decimal text roughly 20 MB+.
- ACC: 200 Hz → 5.76 M samples × 6 bytes = 34.6 MB; 50 Hz → 8.6 MB; 25 Hz → 4.3 MB.
- Base64 adds one third. An RR-only night, gzip-compressed and Base64-encoded, stays far below the roughly 1 MB Android Binder limit and is feasible as a copy-paste code; ECG or ACC nights are not and need file download or the share sheet.
- Write in chunks every few seconds so that a tab discard or crash loses seconds, not the night.

### Gaps
- No official statement of a clipboard size limit specific to Chrome's `navigator.clipboard.writeText` on Android was found.
- Chrome's exact auto-grant heuristics for `persist()` (installed PWA, notifications permission, engagement) were not confirmed from a primary source in this run.

---

## 9. PWA installability and offline operation with Web Bluetooth

### Takeaway
Web Bluetooth is a Window-only API: a service worker can cache the app for offline use but cannot hold the connection, so installing the app does not enable background recording.

### Cited Findings
- **[OFFICIAL]** Web Bluetooth interfaces are declared `[Exposed=Window, SecureContext]`. — [Web Bluetooth specification](https://bluetooth.spec.whatwg.org/)
- **[OFFICIAL]** Web Bluetooth is not available in Android WebView (`webview_android: false`). — [BCD Bluetooth.json](https://github.com/mdn/browser-compat-data/blob/main/api/Bluetooth.json)
- **[OFFICIAL]** Screen Wake Lock works in installed web apps on Chrome; on iOS only from 18.4 in home-screen apps. — [BCD WakeLock.json](https://github.com/mdn/browser-compat-data/blob/main/api/WakeLock.json)
- **[DEV]** h10-logger is a plain page that "can be added to the home screen"; HTTPS via GitHub Pages is sufficient. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger)
- **[DEV]** The H10 Web Bluetooth apps found are static files with no backend (CardioTrace: three static files, "no build step and no backend"). — [CardioTrace README](https://github.com/matcasti/CardioTrace)

### Inferences
- A service-worker update that reloads the page during a recording would drop the connection (GATT objects are invalidated and `getDevices()` is flag-gated); defer `skipWaiting`/reload while recording.
- Links opened inside social-media in-app browsers (WebView) will not have Web Bluetooth; detect `navigator.bluetooth` and instruct users to open in Chrome.

### Gaps
- No source documents a specific bad interaction between service workers and Web Bluetooth beyond the Window-only exposure.

---

## 10. Other sensors over Web Bluetooth (scope extension)

### Takeaway
Any strap implementing the standard Heart Rate service works for HR, but RR availability must be detected at runtime from flag bit 4, because vendor support varies and optical devices generally send none (or derived pulse-to-pulse values through a proprietary channel). Raw ECG over an openly documented BLE protocol is available from Polar H10 (PMD) and Movesense (GATT SensorData Protocol); the Polar H9 has no PMD.

### Cited Findings
- **[OFFICIAL]** RR-Interval is an optional field in 0x2A37, signalled by flag bit 4. — [Heart Rate Service 1.0](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html)
- **[OFFICIAL]** Polar H9: "Heart rate as beats per minute and RR Interval in ms"; "Polar H9 doesn't support any streaming over BLE Polar Measurement Data (PMD) service". H9 firmware 2.3.2 received the same Secure-mode switch as the H10 (per a news site citing Polar's notes). — [PolarH9.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarH9.md), [the5krunner, 21 Nov 2026](https://the5krunner.com/2026/11/21/quick-read-polar-h10-secure-mode/)
- **[OFFICIAL]** Polar Verity Sense: HR, PPG, pulse-to-pulse interval (PPI, "extracted from PPG signal"), ACC 52 Hz, gyro, magnetometer via PMD. "When PPI recording is enabled, HR is only updated every 5 seconds" and the first PPI batch takes about 25 s. Polar OH1: HR, PPG, PPI, ACC 50 Hz; "Skin contact detection is very unreliable in Polar OH1". PPI frames carry an error estimate in ms and validity flags. — [PolarVeritySense.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarVeritySense.md), [PolarOH1.md](https://github.com/polarofficial/polar-ble-sdk/blob/master/documentation/products/PolarOH1.md), [online_measurement.pdf Table 22](https://github.com/polarofficial/polar-ble-sdk/blob/master/technical_documentation/online_measurement.pdf)
- **[DEV, vendor compatibility list]** Elite HRV lists as RR-capable: Polar H10 (strongly recommended), H7, H9, 4iiii Viiiiva, Zephyr HxM (Bluetooth 4.0), Cardiosport TP3, Suunto Smart Belt, Garmin HRM-Dual and HRM-Pro ("not been tested in-house", per Garmin support), Aidlab and others. Listed as *not* providing confirmed RR intervals: Polar Verity Sense and OH1, Wahoo TICKR FIT armband, Wahoo BLUEHR, Fitbit Charge HR, Biostrap, MyZone MZ-3, Mio ALPHA and more, several with manufacturer confirmation that they "do not transmit RR intervals to 3rd party apps". Whoop, Oura, Apple Watch are "closed-platform". — [Elite HRV compatible monitors](https://elitehrv.com/heart-variability-monitors-and-elite-hrv-compatible-monitors)
- **[OFFICIAL]** Movesense: custom GATT service `34802252-7185-4d5d-b431-630e7050e8f0`, write characteristic `34800001-7185-4d5d-b431-630e7050e8f0`, notify characteristic `34800002-7185-4d5d-b431-630e7050e8f0`; commands HELLO = 0, SUBSCRIBE = 1 (reference byte + resource path such as "/Meas/Acc/13"), UNSUBSCRIBE = 2; notifications DATA (0x2) / DATA_PART2 (0x3) with SBEM-encoded payload. The page indicates this depends on the `gatt_sensordata_app` firmware. — [Movesense GATT SensorData Protocol](https://movesense.com/docs/esw/gatt_sensordata_protocol/)
- **[UNVERIFIED, search snippet]** Movesense FAQ lists ECG sample rates 125/128/200/250/256/500/512 Hz; a sample app exposes the standard Heart Rate service. — [Movesense FAQ](https://www.movesense.com/faq/)
- **[OFFICIAL, abstract]** Movesense Medical single-channel ECG has been used alongside the H10 in validation work (respiratory rate from ECG outperformed RR-derived estimates from the H10). — [PubMed 36236256](https://pubmed.ncbi.nlm.nih.gov/36236256/)
- **[DEV/vendor pages, UNVERIFIED]** Smartwatches: Apple Watch does not natively expose the standard Heart Rate service; third-party watch apps (e.g. HeartCast, Echo, WatchLink) fill the gap. Pixel Watch 2 gained native HR broadcasting with Wear OS 6; Amazfit has "Heart Rate Push"; Garmin watches can broadcast wrist HR; Galaxy Watch claims conflict (native setting vs additional app needed). None of these sources mention RR intervals in the broadcast. — [HeartCast](https://www.heartcast.app/), [gadgetsandwearables.com](https://gadgetsandwearables.com/2025/10/11/google-pixel-watch-2-heart-rate-broadcasting/), [breathball.com](https://breathball.com/supported-bluetooth-heart-rate-monitors/), [heartresonance.app](https://heartresonance.app/blog/connecting-heart-rate-devices.html)
- **[DEV]** CardioTrace's runtime approach: any standard HR sensor supplies RR; ECG is requested and "gracefully degrades"; after 6 s without ECG it shows "ECG not available for this device"; device type (ECG strap vs optical) cannot be read from the profile and is only inferred from the name. — [CardioTrace README](https://github.com/matcasti/CardioTrace)
- **[CODE]** PMD feature read returns a bitmask (H10: ECG + ACC; Verity: PPG, ACC, PPI, GYRO, MAG), which identifies capabilities without device-name matching. — [bleakheart _core.py](https://github.com/fsmeraldi/bleakheart/blob/main/src/bleakheart/_core.py)

### Inferences
- Runtime capability detection, in order: (1) connect with filter `services: [0x180D]` and all optional services declared; (2) on the first few 0x2A37 notifications check bit 4 and whether RR values actually arrive; (3) try `getPrimaryService(PMD)`; if present, read the control point and decode the feature bitmask; (4) try the Movesense service UUID; (5) otherwise HR-only mode.
- RR from optical sensors, where present at all, is pulse-to-pulse timing with higher error; label the data source in every recording.
- Bonding problems are likely for any strap that adopts mandatory encryption (Polar H10/H9 Secure mode is the documented case); Chrome's on-demand pairing covers only Android and macOS.

### Gaps
- No primary source (manufacturer documentation or measured trace) was found confirming RR over BLE for Garmin HRM-Dual/HRM-Pro/HRM 600, Wahoo TICKR/TRACKR chest straps, Coospo, Magene or Suunto; the Elite HRV list is second-hand and undated. These need a bench test (check flag bit 4).
- No comparative RR-accuracy study between brands was found; review-site numbers were untraceable and are omitted.
- Whether Whoop/Oura/Fitbit/Samsung broadcast modes include RR: not found (Whoop and Oura did not appear in any result).
- Movesense resource paths for ECG and HR with RR (`/Meas/ECG/{rate}`, `/Meas/HR`) were not on the opened page.

---

## 11. Reaching users without Web Bluetooth: iOS, Firefox, Safari, and file import (scope extension)

### Takeaway
On iPhone/iPad the only routes are third-party WebBLE browsers (Bluefy) or a Safari extension that injects `navigator.bluetooth` (beacio, listed by the CG as iOSWebBLE); no non-WebKit engine has shipped. For Firefox and desktop Safari, file import is the realistic fallback: Garmin FIT (HRV message), Polar Flow RR CSV and plain RR text files carry beat-to-beat data, while Fitbit exports only derived HRV.

### Cited Findings
**iOS/iPadOS**
- **[OFFICIAL]** The CG status doc names WebBLE and Bluefy as iOS apps supporting the GATT Communication API, and notes that Web Bluetooth "can be polyfilled inside Safari itself via the iOSWebBLE Safari extension, which bridges `navigator.bluetooth` to CoreBluetooth ... This is a userland extension, not native WebKit support." — [implementation-status.md](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- **[DEV, vendor page]** Bluefy (PNN Soft): iOS browser exposing Web Bluetooth; claims over 2 million downloads; pages must be HTTPS. The vendor page does not document background/lock-screen behaviour, API coverage or wake lock. App-store aggregators list it as free, version 3.9.3 updated 27 Jan 2026. — [bluefy.app](https://bluefy.app/); aggregator data [UNVERIFIED] via [AppBrain](https://www.appbrain.com/appstore/bluefy-web-ble-browser/ios-1492822055)
- **[DEV, vendor page]** beacio (ioswebble.com redirects there): free Safari extension for iOS/iPadOS 18.0+, enabled under Safari > Manage Extensions with "Allow on Every Website"; claims support for `requestDevice()` incl. filters, GATT read/write/notifications, `getDevices()`, `watchAdvertisements()`, `requestLEScan()`, `getAvailability()`; claims BLE connections continue while Safari is in the background "with the companion app"; background alerts need a "website pass" (other HTTPS sites get 30 days from first request); not available in Private Browsing, other iOS browsers or in-app mini-browsers; sites "need no code changes". An App Store listing seen in search states iOS 26.0+ (conflict with the 18.0 claim). — [beacio.com](https://beacio.com/), [App Store listing](https://apps.apple.com/app/id6761301368)
- **[DEV]** One open-source project is built specifically for "polar h10 and bluefy". — [janjan36/ekg](https://github.com/janjan36/ekg)
- **[DEV, news]** EU DMA: Apple has allowed alternative engines in the EU since early 2024, but as of 24 Nov 2026 "zero launched"; Mozilla calls the conditions "unworkable" (EU-only distribution would require a separate app); Google backed the complaint; the Commission is in talks with Apple. Google's 2023 Blink-for-iOS build was a prototype only. — [MacRumors, 24 Nov 2026](https://www.macrumors.com/2026/11/24/google-ios-eu-browser-rules/)
- **[DEV]** CardioTrace simply blocks iOS ("not available on any iOS browser") and uses the Web Share API for export there. — [CardioTrace README](https://github.com/matcasti/CardioTrace)

**ANT+ via WebUSB**
- **[DEV]** WebANT: "Works with Google Chrome on MacOS, Linux (Ubuntu) and Android. Requires ANT+ stick on all operating systems. Support for Windows 10 might be possible in the future"; early demo with known state problems on reload. npm packages `ant-plus-next` and `web-ant-plus` offer a WebUSB stick class with a heart-rate sensor profile (seen in search, not opened). — [dvmarinoff/WebANT](https://github.com/dvmarinoff/WebANT)

**File formats**
- **[OFFICIAL, source code]** Garmin FIT: message 78 `hrv` ("Heart rate variability") with field 0 `time`, uint16 array, scale 1000, unit s ("Time between beats"); a newer `beatIntervals` message (290, "Array of heart beat intervals") also exists. Garmin publishes an official JavaScript decoder (`@garmin/fitsdk`, ES modules, runs in browsers) under the FIT Protocol License Agreement. — [garmin/fit-javascript-sdk profile.js](https://github.com/garmin/fit-javascript-sdk/blob/main/src/profile.js), [README](https://github.com/garmin/fit-javascript-sdk)
- **[UNVERIFIED, forum snippets]** FIT `hrv` messages hold 1–5 RR values each, unused slots 65535, carry no timestamp (beat times by cumulative sum), and are written only when HRV logging is enabled on the watch. — [Garmin FIT forum](https://forums.garmin.com/developer/fit-sdk/f/discussion/255690/fit-file-hrv-data-array-interpretation)
- **[OFFICIAL]** Polar Flow: RR data "can be exported as a CSV file from the Training analysis page in the Flow web service" for sessions recorded with an ECG sensor (H10, H9) on listed watches; **not** for sessions done in the Polar Flow or Beat app, not for H10 internal-memory sessions, not for optical HR. — [Polar: RR interval data export](https://support.polar.com/uk-en/rr-data-export)
- **[UNVERIFIED, search snippet]** Polar Flow session export formats: GPX, TCX, CSV, (FIT in some regions), or ZIP. — [Polar: export training sessions](https://support.polar.com/en/export-training-sessions-flow)
- **[DEV/UNVERIFIED]** Apple Health `export.xml` contains `HeartRateVariabilityMetadataList` / `InstantaneousBeatsPerMinute` elements inside HRV records (one user counted about 6 000 entries), i.e. beat-level instantaneous BPM for the short HRV measurement windows, not a continuous RR stream; Apple developer-forum posts say there is no API for continuous raw beat-to-beat data. — [Apple discussion thread](https://discussions.apple.com/thread/254202523), [Apple developer forum](https://developer.apple.com/forums/thread/746218)
- **[UNVERIFIED, snippets]** Fitbit/Google Takeout: HRV as RMSSD at 5-minute granularity during sleep plus a beat-interval histogram; heart rate as timestamp/bpm JSON; no raw RR. — [Fitbit community](https://community.fitbit.com/t5/Product-Feedback/Export-Heart-Rate-Variability-HRV-Data/m-p/4587227), [Google help](https://support.google.com/fitbit/answer/14236615)
- **[DEV]** RR text files: CardioTrace imports "One value per line (Elite HRV, Kubios, HRV Logger…)" in ms (or seconds when the median is < 10) and delimiter-separated tables with a column named RR/RRI/IBI/NN/PPI, and exports one RR per line "Compatible with tools like Kubios HRV". — [CardioTrace README](https://github.com/matcasti/CardioTrace)
- **[OFFICIAL]** EDF: header of 256 + ns × 256 ASCII bytes, then data records of 2-byte two's-complement samples per signal; sampling rate = samples per record ÷ record duration; EDF+ specification linked alongside. — [EDF specification](https://www.edfplus.info/specs/edf.html)
- **[DEV]** h10-logger writes ECG/ACC/RR/HR text files with the same names and columns as the Android app "Polar Sensor Logger", a de-facto interchange format for H10 raw data. — [GitHubRagar/h10-logger](https://github.com/GitHubRagar/h10-logger)

### Inferences
- Support matrix for the product: full live recording = Chromium on Android/Windows/macOS/ChromeOS; iOS = "works in Bluefy or with the beacio extension" (both third-party, behaviour unverified, must be tested with H10 firmware 4.3.2 pairing); Firefox/desktop Safari = import only.
- A beacio/Bluefy user looks like a normal `navigator.bluetooth` client; feature-detect the API rather than sniffing the browser name (beacio notes that name-based checks break it).
- Import priorities by information content: FIT with `hrv` messages and RR text/CSV (true beat-to-beat) > TCX/GPX/CSV with 1 Hz heart rate (averaged; unusable for HRV) > Fitbit/Apple summaries.
- ANT+ over WebUSB only helps on Chromium desktop/Android (the same browsers that already have Web Bluetooth), so it adds device coverage (ANT-only straps), not platform coverage; Firefox and Safari do not implement WebUSB either (not verified in this run).

### Gaps
- Bluefy: lock-screen/background behaviour, exact API coverage and current price were not confirmed from a primary source; the "WebBLE" app's current availability and price were not checked.
- PhysioNet WFDB, Suunto export, Oura and Whoop exports, and Kubios/HRV Logger file specifications were not researched from primary sources.
- Whether Apple Health exports include ECG-app voltage CSVs alongside `export.xml` was only mentioned by a forum user.
- WebUSB/Web Serial/WebHID browser support tables were not opened.
