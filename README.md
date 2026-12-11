# NetPulse Map for Lively Wallpaper

For Lively Wallpaper: live map of active internet connections (usa) served locally.  

![Banner](screenshot-thumb.png)

**Launch & run:**
1. Download `netpulse-win64.zip`.
2. Extract to `C:\Users\Admin\AppData\Local\NetPulseMap`.
3. Run `C:\Users\Admin\AppData\Local\NetPulseMap\bin\netpulse.exe`.
4. The tray icon appears; preview URL appears at `C:\Users\Admin\AppData\Local\NetPulseMap\url.txt`.

**Use in Lively Wallpaper:**
1. Open Lively Wallpaper → Settings → General → Load element (web card).
2. Paste the URL from `url.txt` as preview URL (for custom element, use html template; for built-in web, use version 1.1+).
3. The wallpaper will now stream live network map at that URL.

**Features:**
- Live traffic counter (download/upload) each exactly 2 seconds.
- All map/views + theme selection in browser view and tray menu.
- Auto-copy the current preview URL to `url.txt` on each run (port always fresh).
- Single writing + no local startup misdirection.  
- No daemons or background services required.

**For developers:**
The web frontend and WebSocket stream are fully modular; you can integrate this URL directly into your own replace wrapper if you prefer.  

**License:** MIT
