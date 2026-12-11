// Registers the app's own Android services in the manifest that `tauri android init` generates
// (src-tauri/gen/android is created on each build, apart from the Kotlin files kept in the
// repository), and makes the app a share target for text. Run after `tauri android init`;
// running it again changes nothing. Also registers the home screen widgets.
import fs from "node:fs";

const MANIFEST = "src-tauri/gen/android/app/src/main/AndroidManifest.xml";

// The background job that uploads notes once the phone is online (SyncJobService.kt).
const SERVICE = `        <service
            android:name=".SyncJobService"
            android:permission="android.permission.BIND_JOB_SERVICE"
            android:exported="false" />
`;

// "Share to Noetic": text shared from another app becomes a rough note (MainActivity.kt).
const SHARE_FILTER = `            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
`;

// Home screen widgets: rough note (RoughNoteWidget.kt, with its box QuickCaptureActivity.kt) and
// pinned notes (GalleryWidget.kt, whose rows come from GalleryWidgetService).
const WIDGETS = `        <receiver
            android:name=".RoughNoteWidget"
            android:label="@string/noetic_rough_widget_label"
            android:exported="false">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/noetic_widget_rough_info" />
        </receiver>
        <receiver
            android:name=".GalleryWidget"
            android:label="@string/noetic_gallery_widget_label"
            android:exported="false">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/noetic_widget_gallery_info" />
        </receiver>
        <service
            android:name=".GalleryWidgetService"
            android:permission="android.permission.BIND_REMOTEVIEWS"
            android:exported="false" />
        <activity
            android:name=".QuickCaptureActivity"
            android:theme="@style/NoeticQuickCapture"
            android:label="@string/noetic_capture_title"
            android:taskAffinity=""
            android:excludeFromRecents="true"
            android:noHistory="true"
            android:windowSoftInputMode="stateVisible|adjustResize"
            android:exported="false" />
`;

let xml = fs.readFileSync(MANIFEST, "utf-8");

/** Adds `block` just before </application>. */
function addToApplication(block, what) {
  const end = xml.lastIndexOf("</application>");
  if (end < 0) {
    console.error(`No </application> in ${MANIFEST}; can't register ${what}.`);
    process.exit(1);
  }
  const lineStart = xml.lastIndexOf("\n", end) + 1;
  xml = xml.slice(0, lineStart) + block + xml.slice(lineStart);
}

if (xml.includes('android:name=".SyncJobService"')) {
  console.log("Manifest already registers SyncJobService.");
} else {
  addToApplication(SERVICE, "SyncJobService");
  console.log("Registered SyncJobService in the manifest.");
}

if (xml.includes("android.intent.action.SEND")) {
  console.log("Manifest already lists Noetic as a share target.");
} else {
  const name = xml.indexOf('android:name=".MainActivity"');
  const open = xml.lastIndexOf("<activity", name);
  const close = xml.indexOf("</activity>", name);
  if (name < 0 || open < 0 || close < 0) {
    console.error(`No MainActivity in ${MANIFEST}; can't add the share target.`);
    process.exit(1);
  }
  // One copy of the app, so a share while it runs reaches it (onNewIntent) instead of opening another.
  const tagEnd = xml.indexOf(">", name);
  let head = xml.slice(open, tagEnd);
  if (!head.includes("android:launchMode")) head = head.replace("<activity", '<activity\n            android:launchMode="singleTask"');
  const lineStart = xml.lastIndexOf("\n", close) + 1;
  xml = xml.slice(0, open) + head + xml.slice(tagEnd, lineStart) + SHARE_FILTER + xml.slice(lineStart);
  console.log("Listed Noetic as a share target for text.");
}

if (xml.includes('android:name=".RoughNoteWidget"')) {
  console.log("Manifest already registers the home screen widgets.");
} else {
  addToApplication(WIDGETS, "the home screen widgets");
  console.log("Registered the home screen widgets.");
}

fs.writeFileSync(MANIFEST, xml);
