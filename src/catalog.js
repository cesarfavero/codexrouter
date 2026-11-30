import { fetchNativeCatalog, fetchNativeCatalogAsync } from './auth.js';
import { catalogPath } from './paths.js';
import { writeJsonAtomic } from './fs-util.js';
import { loadRegistry, saveRegistry } from './store.js';

export const ROUTER_PREFIX = 'codexrouter/';
export const GATEWAY_SLUG = 'codexrouter/gateway';
export const GATEWAY_DISPLAY_NAME = 'Router';
export const ROUTER_MODEL_PREFIX = 'Router · ';

export function isGatewaySlug(value) {
  return value === GATEWAY_SLUG;
}

export function parseAccountModelSlug(value) {
  if (typeof value !== 'string' || !value.startsWith(ROUTER_PREFIX) || isGatewaySlug(value)) return null;
  const [, accountId, ...modelParts] = value.split('/');
  return accountId && modelParts.length ? { accountId, modelSlug: modelParts.join('/') } : null;
}

export function modelsFromCatalog(catalog) {
  if (Array.isArray(catalog)) return catalog;
  if (catalog && Array.isArray(catalog.models)) return catalog.models;
  throw new Error('Unsupported Codex model catalog shape. Expected an array or { models: [] }.');
}

function cloneCatalogWithModels(template, models) {
  if (Array.isArray(template)) return models;
  return { ...structuredClone(template), models };
}

export function listVisibleNativeModels(catalog) {
  return modelsFromCatalog(catalog).filter(model =>
    model
    && typeof model === 'object'
    && typeof model.slug === 'string'
    && model.slug
    && !model.slug.startsWith(ROUTER_PREFIX)
    && (!model.visibility || model.visibility === 'list')
  );
}

export function summarizeNativeModels(catalog) {
  return listVisibleNativeModels(catalog).map(model => ({
    slug: model.slug,
    name: model.display_name ?? model.name ?? model.slug,
  }));
}

export function chooseNativeModel(catalog, preferredModel = null) {
  const models = listVisibleNativeModels(catalog);
  if (!models.length) return null;
  if (preferredModel && models.some(model => model.slug === preferredModel)) return preferredModel;
  return models.find(model => /(?:^|[-_/])(luna|mini|nano|fast)(?:$|[-_/])/i.test(model.slug))?.slug
    ?? models.find(model => model.is_default !== true)?.slug
    ?? models[0].slug;
}

export function buildGatewayCatalog(accountCatalogs, activeAccountId) {
  if (!accountCatalogs.length) throw new Error('At least one account catalog is required.');
  const activeEntry = accountCatalogs.find(item => item.account.id === activeAccountId) ?? accountCatalogs[0];
  const nativeModel = chooseNativeModel(activeEntry.catalog, activeEntry.account.preferredModel);
  if (!nativeModel) {
    throw new Error(`The active account “${activeEntry.account.label}” does not expose a list-visible Codex model.`);
  }
  const source = listVisibleNativeModels(activeEntry.catalog).find(model => model.slug === nativeModel);
  const gateway = structuredClone(source);
  gateway.slug = GATEWAY_SLUG;
  gateway.display_name = GATEWAY_DISPLAY_NAME;
  gateway.description = 'CodexRouter managed gateway. Select this model to use automatic account switching.';
  gateway.visibility = 'list';
  // App Server sorts by priority before paginating. Copying a native model's
  // priority can omit the gateway from a picker that uses the first page.
  gateway.priority = 0;
  gateway.supported_in_api = true;
  // Router may resolve to a different native model, including models that do
  // not support Responses Lite. Keep the gateway on the full Responses path.
  gateway.use_responses_lite = false;
  gateway.is_default = true;
  gateway.upgrade = null;
  delete gateway.availability_nux;
  const models = [gateway];
  for (const sourceModel of listVisibleNativeModels(activeEntry.catalog)) {
      const model = structuredClone(sourceModel);
      model.display_name = `${ROUTER_MODEL_PREFIX}${sourceModel.display_name ?? sourceModel.name ?? sourceModel.slug}`;
      model.visibility = 'list';
      model.supported_in_api = true;
      models.push(model);
  }
  return cloneCatalogWithModels(activeEntry.catalog, models.filter((model, index, list) => list.findIndex(item => item.slug === model.slug) === index));
}

export function syncCatalog(registry) {
  if (!registry.accounts.length) throw new Error('No accounts configured.');

  const accountCatalogs = registry.accounts.flatMap(account => {
    try {
      return [{ account, catalog: fetchNativeCatalog(account.codexHome) }];
    } catch {
      return [];
    }
  });
  return writeSyncedCatalog(registry, accountCatalogs);
}

export async function syncCatalogAsync(registry) {
  if (!registry.accounts.length) throw new Error('No accounts configured.');
  const fetched = await Promise.all(registry.accounts.map(async account => {
    try {
      return { account, catalog: await fetchNativeCatalogAsync(account.codexHome) };
    } catch {
      return null;
    }
  }));
  // Authentication and account preferences may change while Codex fetches its
  // catalog. Merge only catalog fields into the latest registry state.
  const currentRegistry = loadRegistry();
  const accountCatalogs = fetched.flatMap(item => {
    if (!item) return [];
    const currentAccount = currentRegistry.accounts.find(account =>
      account.id === item.account.id && account.codexHome === item.account.codexHome);
    return currentAccount ? [{ account: currentAccount, catalog: item.catalog }] : [];
  });
  return writeSyncedCatalog(currentRegistry, accountCatalogs);
}

function writeSyncedCatalog(registry, accountCatalogs) {
  if (!accountCatalogs.length) throw new Error('No connected account returned a usable Codex model catalog.');
  const activeAccount = registry.accounts.find(account =>
    account.id === registry.defaultAccountId && account.enabled !== false)
    ?? registry.accounts.find(account => account.enabled !== false);
  if (!activeAccount) throw new Error('No enabled account is available for the gateway catalog.');
  const activeEntry = accountCatalogs.find(item => item.account.id === activeAccount.id);
  if (!activeEntry) throw new Error(`The active account “${activeAccount.label}” did not return a usable Codex model catalog.`);

  let registryChanged = false;
  for (const { account, catalog } of accountCatalogs) {
    const visible = listVisibleNativeModels(catalog);
    const preferredModel = account.modelSelectionSource === 'user'
      ? chooseNativeModel(catalog, account.preferredModel)
      : chooseNativeModel(catalog);
    if (account.preferredModel !== preferredModel || account.nativeModelCount !== visible.length) {
      account.preferredModel = preferredModel;
      account.modelSelectionSource = account.modelSelectionSource === 'user' ? 'user' : 'automatic';
      account.nativeModelCount = visible.length;
      registryChanged = true;
    }
    const availableModels = summarizeNativeModels(catalog);
    if (JSON.stringify(account.availableModels ?? []) !== JSON.stringify(availableModels)) {
      account.availableModels = availableModels;
      registryChanged = true;
    }
  }
  if (registryChanged) saveRegistry(registry);

  const nativeModel = chooseNativeModel(activeEntry.catalog, activeEntry.account.preferredModel);
  const combined = buildGatewayCatalog(accountCatalogs, activeEntry.account.id);
  writeJsonAtomic(catalogPath(), combined, 0o600);

  return {
    path: catalogPath(),
    combined,
    accountCatalogs,
    activeAccount: activeEntry.account,
    nativeModel,
  };
}
