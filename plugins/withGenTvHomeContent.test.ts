import {
  addTvReleaseSigning,
  configureHomeManifest,
} from "./withGenTvHomeContent";

jest.mock("expo/config-plugins", () => ({}));

test("registers one discovery service, one scoped cover provider and one click activity", () => {
  const manifest: Parameters<typeof configureHomeManifest>[0] = {
    queries: [{ package: [{ $: { "android:name": "existing.package" } }] }],
    application: [{ activity: [{ $: { "android:name": ".MainActivity" } }] }],
  };
  const main: Parameters<typeof configureHomeManifest>[1] = {};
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
  expect(
    manifest.queries?.[0].package?.map((item) => item.$["android:name"]),
  ).toEqual(["existing.package", "com.gentv.tv"]);
  const app = manifest.application?.[0];
  expect(app?.service).toHaveLength(1);
  expect(
    app?.service?.[0]["intent-filter"]?.[0].action[0].$["android:name"],
  ).toBe("com.gentv.tv.home.BIND_CONTENT");
  expect(app?.provider?.map((provider) => provider.$)).toEqual([
    expect.objectContaining({
      "android:exported": "false",
      "android:grantUriPermissions": "true",
      "android:authorities": "${applicationId}.gentv.covers",
    }),
  ]);
  expect(app?.activity).toHaveLength(2);
  expect(app?.activity?.[1].$["android:exported"]).toBe("true");
});

test("signs locally only when signing.properties exists and leaves one APK", () => {
  const groovy = addTvReleaseSigning("android { }");
  expect(addTvReleaseSigning(groovy)).toBe(groovy);
  expect(groovy).toContain("rootProject.file('../signing.properties')");
  expect(groovy).toContain("if (genTvSigningFile.isFile())");
  expect(groovy).toContain("buildTypes.release.signingConfig");
  expect(groovy).toContain("splits.abi.enable = false");
});
