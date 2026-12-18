import {
  addLocalReleaseSigning,
  configureHomeManifest,
} from "./withGenTvHomeContent";

jest.mock("expo/config-plugins", () => ({}));

test("registers GenTV discovery, scoped covers, and visibility for stock and ROM launchers", () => {
  const main: Parameters<typeof configureHomeManifest>[1] = {
    $: { "android:name": ".MainActivity" },
  };
  const manifest: Parameters<typeof configureHomeManifest>[0] = {
    queries: [
      {
        package: [{ $: { "android:name": "existing.package" } }],
        intent: [{ action: [{ $: { "android:name": "existing.action" } }] }],
      },
    ],
    application: [{ activity: [main] }],
  };
  configureHomeManifest(manifest, main);
  configureHomeManifest(manifest, main);
  expect(main["meta-data"]).toEqual([
    {
      $: {
        "android:name": "com.gentv.tv.home.PROTOCOL_MAJOR",
        "android:value": "1",
      },
    },
    {
      $: {
        "android:name": "com.gentv.tv.home.CONTENT_SERVICE",
        "android:value": "expo.modules.gentvhomecontent.HomeContentService",
      },
    },
  ]);
  expect(manifest.queries).toEqual([
    {
      package: [
        { $: { "android:name": "existing.package" } },
        { $: { "android:name": "com.gentv.tv" } },
      ],
      intent: [
        { action: [{ $: { "android:name": "existing.action" } }] },
        {
          action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
          category: [{ $: { "android:name": "android.intent.category.HOME" } }],
        },
        {
          action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
          category: [
            { $: { "android:name": "android.intent.category.COMMON_HOME" } },
          ],
        },
        {
          action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
          category: [
            { $: { "android:name": "android.intent.category.HOME.CC" } },
          ],
        },
      ],
    },
  ]);
  const app = manifest.application?.[0];
  expect(app?.service).toHaveLength(1);
  expect(
    app?.service?.[0]["intent-filter"]?.[0].action[0].$["android:name"],
  ).toBe("com.gentv.tv.home.BIND_CONTENT");
  expect(app?.provider?.map((provider) => provider.$)).toEqual([
    expect.objectContaining({
      "android:exported": "false",
      "android:grantUriPermissions": "true",
      "android:authorities": `\${applicationId}.gentv.covers`,
    }),
  ]);
  expect(app?.activity).toHaveLength(2);
  expect(app?.activity?.[1].$["android:exported"]).toBe("true");
});

test("signs locally only when signing.properties exists and leaves one APK", () => {
  const groovy = addLocalReleaseSigning("android { }", true);
  expect(addLocalReleaseSigning(groovy, true)).toBe(groovy);
  expect(groovy).toContain("rootProject.file('../signing.properties')");
  expect(groovy).toContain("if (genTvSigningFile.isFile())");
  expect(groovy).toContain("buildTypes.release.signingConfig");
  expect(groovy).toContain("splits.abi.enable = false");
});

test("uses the same local release signing for phone builds", () => {
  const groovy = addLocalReleaseSigning("android { }", false);
  expect(groovy).toContain(
    "buildTypes.release.signingConfig = signingConfigs.genTvLocalRelease",
  );
  expect(groovy).not.toContain("splits.abi.enable = false");
});
