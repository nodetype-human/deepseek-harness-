/**
 * Prompt Catalog Service Definition (`ctx.promptCatalog`): the registry of
 * signature-linked prompts — every prompt is a first-class
 * {@link PromptDef} (typed signature plus fulfilling text), never a hardcoded
 * string. Registrations are Cordis effects owned by the registering fiber;
 * lookups resolve across the composed catalogue in registration order.
 * @module @deepseek-ai/dsh-prompt-catalog
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { PromptDef, PromptFamily, SignatureId } from '@deepseek-ai/dsh-prompt-signature'

declare module '@deepseek-ai/cordis' {
  interface Context {
    promptCatalog: PromptCatalog
  }

  interface Events {
    /**
     * Emitted when any catalogue registration is added or withdrawn.
     * @mode emit
     */
    'prompt-catalog/change'(): void
  }
}

/** One catalogue entry with its optional family attribution. */
interface CatalogEntry {
  /** The family the def was registered under; absent for standalone defs. */
  readonly family: string | undefined
  /** The registered prompt definition. */
  readonly def: PromptDef
}

/** Validate the registration-time contract one prompt definition must satisfy. */
function validatePromptDef(def: PromptDef): void {
  if (typeof def.version !== 'string' || def.version.trim().length === 0) {
    throw new TypeError(`prompt catalog: prompt "${def.name}" must carry a non-empty version`)
  }
  if (typeof def.text !== 'string' || def.text.trim().length === 0) {
    throw new TypeError(`prompt catalog: prompt "${def.name}" v${def.version} must carry non-empty text`)
  }
  if (def.inputFields.length === 0 || def.outputFields.length === 0) {
    throw new TypeError(
      `prompt catalog: prompt "${def.name}" v${def.version} must declare at least one input and one output field`,
    )
  }
}

/**
 * Registry of signature-linked prompts. Every contribution is a Cordis effect
 * that unwinds with its registering fiber; duplicate name+version pairs and
 * duplicate family names throw. Lookups read the composed catalogue in
 * registration order: family prompts first in family order, then standalone
 * defs.
 */
export class PromptCatalog extends Service {
  private readonly entries: CatalogEntry[] = []
  private readonly familyNames = new Set<string>()

  constructor(ctx: Context) {
    super(ctx, 'promptCatalog')
  }

  /**
   * Register one standalone prompt definition outside any family. A duplicate
   * name+version pair throws.
   * @param def - the signature-linked prompt to register.
   * @returns the exact Cordis effect disposer.
   */
  register(def: PromptDef): () => void {
    validatePromptDef(def)
    this.assertNoDuplicate(def.name, def.version)
    // oxlint-disable-next-line typescript/no-misused-promises -- exact synchronous disposer preserves Cordis effect identity
    return this.ctx.effect(function* (this: PromptCatalog) {
      const entry: CatalogEntry = { family: undefined, def }
      this.entries.push(entry)
      yield () => {
        this.entries.splice(this.entries.indexOf(entry), 1)
        this.ctx.emit('prompt-catalog/change')
      }
      this.ctx.emit('prompt-catalog/change')
    }.bind(this), 'promptCatalog.register()')
  }

  /**
   * Register one prompt family; every prompt in the family is attributed to
   * it. A duplicate family name or any duplicate name+version pair throws
   * without registering the rest.
   * @param family - the named family to register.
   * @returns one disposer withdrawing the whole family.
   */
  registerFamily(family: PromptFamily): () => void {
    if (family.name.trim().length === 0) {
      throw new TypeError('prompt catalog: a family name must be a non-empty string')
    }
    if (this.familyNames.has(family.name)) {
      throw new Error(`prompt catalog: family "${family.name}" is already registered`)
    }
    for (const def of family.prompts) {
      validatePromptDef(def)
      this.assertNoDuplicate(def.name, def.version)
    }
    // oxlint-disable-next-line typescript/no-misused-promises -- exact synchronous disposer preserves Cordis effect identity
    return this.ctx.effect(function* (this: PromptCatalog) {
      const added: CatalogEntry[] = family.prompts.map(def => ({ family: family.name, def }))
      this.familyNames.add(family.name)
      this.entries.push(...added)
      yield () => {
        for (const entry of added) {
          this.entries.splice(this.entries.indexOf(entry), 1)
        }
        this.familyNames.delete(family.name)
        this.ctx.emit('prompt-catalog/change')
      }
      this.ctx.emit('prompt-catalog/change')
    }.bind(this), 'promptCatalog.registerFamily()')
  }

  /**
   * Every registered prompt, detached, in registration order.
   * @returns a fresh array over the registered definitions.
   */
  catalog(): PromptDef[] {
    return this.entries.map(entry => entry.def)
  }

  /**
   * Every registered family with its prompts, detached, in registration order.
   * Standalone defs are not part of any family.
   * @returns a fresh family list.
   */
  families(): PromptFamily[] {
    const families: PromptFamily[] = []
    for (const name of this.familyNames) {
      families.push({
        name,
        prompts: this.entries.filter(entry => entry.family === name).map(entry => entry.def),
      })
    }
    return families
  }

  /**
   * Resolve a prompt by name; when a signature has several variants this
   * returns the first registered (the baseline).
   * @param name - signature name to resolve.
   * @returns the baseline definition, or `undefined` when unknown.
   */
  byName(name: SignatureId | string): PromptDef | undefined {
    return this.entries.find(entry => entry.def.name === name)?.def
  }

  /**
   * Every variant of one signature, in registration order — the candidate set
   * a prompt-optimization loop selects from.
   * @param name - signature name to collect.
   * @returns a fresh array of that signature's variants.
   */
  variants(name: SignatureId | string): PromptDef[] {
    return this.entries.filter(entry => entry.def.name === name).map(entry => entry.def)
  }

  /**
   * Resolve one exact variant by name and version.
   * @param name - signature name to resolve.
   * @param version - exact version to resolve.
   * @returns the matching definition, or `undefined` when unknown.
   */
  variant(name: SignatureId | string, version: string): PromptDef | undefined {
    return this.entries.find(entry => entry.def.name === name && entry.def.version === version)?.def
  }

  /**
   * The parentage chain of one variant from itself up to its baseline (root
   * last), following `parentVersion` edges. A variant with no parent yields
   * just itself; an unknown start yields an empty chain.
   * @param name - signature name to walk.
   * @param version - variant version to start from.
   * @returns the chain, itself first.
   */
  ancestry(name: SignatureId | string, version: string): PromptDef[] {
    const chain: PromptDef[] = []
    let cursor = this.variant(name, version)
    while (cursor !== undefined) {
      chain.push(cursor)
      cursor = cursor.parentVersion === undefined
        ? undefined
        : this.variant(name, cursor.parentVersion)
    }
    return chain
  }

  /**
   * Resolve one signature's serving variant: the exact version when supplied,
   * otherwise the most recently registered variant.
   * @param name - signature name to resolve.
   * @param version - optional exact version.
   * @returns the resolved definition, or `undefined` when unknown.
   */
  resolve(name: SignatureId | string, version?: string): PromptDef | undefined {
    if (version !== undefined) return this.variant(name, version)
    const variants = this.variants(name)
    return variants.at(-1)
  }

  /** Reject a name+version pair the catalogue already holds. */
  private assertNoDuplicate(name: SignatureId, version: string): void {
    if (this.variant(name, version) !== undefined) {
      throw new Error(`prompt catalog: prompt "${name}" v${version} is already registered`)
    }
  }
}

export default PromptCatalog
