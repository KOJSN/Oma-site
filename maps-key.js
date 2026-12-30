/* The Apple Maps key for omanails.com. The only line to edit is `key`.

   Where it comes from: developer.apple.com/account → Services → Maps →
   Tokens → +. Type "MapKit JS", restriction "Domain", website omanails.com,
   no expiration.

   This one is meant to be seen: Apple's map reads it in the open, and Apple
   only accepts it from omanails.com. It is NOT the Maps private key (a .p8
   file). A .p8 file must never go here, in GitHub, or in a chat.

   live: false → only a browser that opened /app.html?map=apple uses Apple's map.
   live: true  → everybody does. With no key, or if Apple ever refuses, the app
   goes on using OpenStreetMap by itself. */
window.OMA_MAPS = {
  key: "eyJraWQiOiJLNTQzSlpaREhTIiwidHlwIjoiSldUIiwiYWxnIjoiRVMyNTYifQ.eyJpc3MiOiI2UVM0QTRUUDQ2IiwiaWF0IjoxNzk4NjEyMTYzLCJvcmlnaW4iOiJvbWFuYWlscy5jb20iLCJzY29wZSI6Im1hcGtpdF9qcyJ9.6TmuRNpatdlUzU6cr2hhuc4cbSsVU62G1diQR_OA0ZvBoZmwDoyVdIQFP1f5uyCm-EfAHZFjacb_GdkEm8IOXw",
  live: false,
};
