import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
} from "expo/config-plugins";

const HOST = "com.gentv.tv";
const PROTOCOL = `${HOST}.home`;
const NAMESPACE = "expo.modules.gentvhomecontent";
const SERVICE = `${NAMESPACE}.HomeContentService`;
const PROVIDER = `${NAMESPACE}.HomeCoverProvider`;
const CLICK = `${NAMESPACE}.HomeClickActivity`;

type Entry = { $: Record<string, string> };
type Component = Entry & { "intent-filter"?: { action: Entry[] }[] };
type Manifest = {
  queries?: { package?: Entry[] }[];
  application?: {
    activity?: Component[];
    service?: Component[];
    provider?: Component[];
  }[];
};

function upsert<T extends Entry>(entries: T[] | undefined, entry: T): T[] {
  return [
    ...(entries ?? []).filter(
      (existing) => existing.$["android:name"] !== entry.$["android:name"],
    ),
    entry,
  ];
}

export function configureHomeManifest(
  manifest: Manifest,
  mainActivity: { "meta-data"?: Entry[] },
) {
  const application = manifest.application?.[0];
  if (!application) throw new Error("GenTV requires an Android application");
  mainActivity["meta-data"] = upsert(
    upsert(mainActivity["meta-data"], {
      $: { "android:name": `${PROTOCOL}.PROTOCOL_MAJOR`, "android:value": "1" },
    }),
    {
      $: {
        "android:name": `${PROTOCOL}.CONTENT_SERVICE`,
        "android:value": SERVICE,
      },
    },
  );
  application.service = upsert(application.service, {
    $: { "android:name": SERVICE, "android:exported": "true" },
    "intent-filter": [
      { action: [{ $: { "android:name": `${PROTOCOL}.BIND_CONTENT` } }] },
    ],
  });
  application.provider = upsert(application.provider, {
    $: {
      "android:name": PROVIDER,
      "android:authorities": "${applicationId}.gentv.covers",
      "android:exported": "false",
      "android:grantUriPermissions": "true",
    },
  });
  application.activity = upsert(application.activity, {
    $: {
      "android:name": CLICK,
      "android:exported": "true",
      "android:noHistory": "true",
      "android:excludeFromRecents": "true",
      "android:theme": "@android:style/Theme.NoDisplay",
    },
  });
  const queries = (manifest.queries ??= []);
  if (queries.length === 0) queries.push({});
  if (
    !queries.some((query) =>
      query.package?.some((entry) => entry.$["android:name"] === HOST),
    )
  ) {
    queries[0].package = upsert(queries[0].package, {
      $: { "android:name": HOST },
    });
  }
}

const SIGNING_MARKER = "// GenTV local release signing";

export function addTvReleaseSigning(contents: string): string {
  if (contents.includes(SIGNING_MARKER)) return contents;
  return `${contents.trimEnd()}

${SIGNING_MARKER}
def genTvSigningFile = rootProject.file('../signing.properties')
if (genTvSigningFile.isFile()) {
    def genTvSigning = new Properties()
    genTvSigningFile.withInputStream { genTvSigning.load(it) }
    def required = ['storeFile', 'storePassword', 'keyAlias', 'keyPassword']
    if (required.any { !genTvSigning.getProperty(it)?.trim() }) {
        throw new GradleException('Incomplete local signing.properties')
    }
    android {
        signingConfigs {
            genTvLocalRelease {
                storeFile genTvSigningFile.parentFile.toPath().resolve(genTvSigning.getProperty('storeFile')).toFile()
                storePassword genTvSigning.getProperty('storePassword')
                keyAlias genTvSigning.getProperty('keyAlias')
                keyPassword genTvSigning.getProperty('keyPassword')
            }
        }
        buildTypes.release.signingConfig = signingConfigs.genTvLocalRelease
        splits.abi.enable = false
    }
}
`;
}

const withGenTvHomeContent: ConfigPlugin = (config) => {
  config = withAndroidManifest(config, (mod) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    configureHomeManifest(mod.modResults.manifest as unknown as Manifest, main);
    return mod;
  });
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== "groovy") {
      throw new Error(
        "GenTV release signing expects a Groovy app build.gradle",
      );
    }
    mod.modResults.contents = addTvReleaseSigning(mod.modResults.contents);
    return mod;
  });
};

export default withGenTvHomeContent;
