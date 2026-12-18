// Siki site plugin for STEAM Community discussions (steamcommunity.com).
//
// Steam has no public API for discussions, so this reads the HTML pages, in English and
// with 50 topics or comments a page. Posting is not supported.
//
//   https://steamcommunity.com/app/<app>/discussions/[0/]          → board app_<app>
//   https://steamcommunity.com/app/<app>/discussions/<n>/          → board app_<app>_<n>
//   https://steamcommunity.com/discussions/forum/<n>/              → board forum_<n>
//   https://store.steampowered.com/app/<app>/…                     → board app_<app>
//   …/<topic>/                                                     → thread
//   …/<topic>/#c<comment>                                          → the comment in its thread
//
// The opening post is post 1 and its postId is the topic id; a comment's postId is its id.
// Posts are numbered with numberPosts, so a number never moves once stored even when a
// comment is deleted on Steam.

// Only types and the numbering helper come from the SDK, so the bundle holds this file's
// code and that one small module.
import { numberPosts } from '@romtenma/siki-site-plugin-sdk/numbering'
import type { BoardInfo, BoardRef, Post, SiteContext, SitePlugin, SiteRef, ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow } from '@romtenma/siki-site-plugin-sdk'

const HOST = 'steamcommunity.com'
const ORIGIN = `https://${HOST}`
/** Topics and comments a page, set by the rgDiscussionPrefs cookie. */
export const PER_PAGE = 50
/** Topic list pages read for a board. */
const LIST_PAGES = 2
/** Comment pages read in one fetch; a longer thread continues on the next update. */
export const MAX_PAGES = 40

/** Board key → path of its topic list, without the origin. */
export function boardPath(board: string): string | null {
  let m = /^app_(\d+)$/.exec(board)
  if (m) return `/app/${m[1]}/discussions/`
  m = /^app_(\d+)_(\d+)$/.exec(board)
  if (m) return `/app/${m[1]}/discussions/${m[2]}/`
  m = /^forum_(\d+)$/.exec(board)
  if (m) return `/discussions/forum/${m[1]}/`
  return null
}

/** Board key → path that a topic id is appended to. */
function topicBase(board: string): string | null {
  const m = /^app_(\d+)$/.exec(board)
  return m ? `/app/${m[1]}/discussions/0/` : boardPath(board)
}

const appBoard = (app: string, sub?: string) => (sub === undefined || sub === '0' ? `app_${app}` : `app_${app}_${sub}`)

/** The cookie that sets the language, the time zone of shown dates and the page sizes. */
export function cookie(now = new Date()): string {
  const offset = -now.getTimezoneOffset() * 60
  const prefs = encodeURIComponent(JSON.stringify({ cTopicsPerPage: PER_PAGE, cTopicRepliesPerPage: PER_PAGE }))
  return `Steam_Language=english; timezoneOffset=${offset},0; rgDiscussionPrefs=${prefs}`
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Decodes character references. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? all
    const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const stripTags = (html: string) => html.replace(/<[^>]*>/g, '')
/** Plain text of an HTML fragment. */
const plainText = (html: string) => decodeEntities(stripTags(html)).replace(/\s+/g, ' ').trim()

/** The address a Steam link leads to, without Steam's link filter page. */
export function linkTarget(href: string): string {
  const url = decodeEntities(href)
  try {
    const u = new URL(url)
    if (u.hostname === HOST && u.pathname.startsWith('/linkfilter/')) return u.searchParams.get('u') ?? u.searchParams.get('url') ?? url
  } catch { /* not a URL */ }
  return url
}

const BREAK = '\u0000'

/**
 * Turns a Steam post body into Siki body HTML. A quote of a comment Siki has a number
 * for becomes `>>n`; other quotes are kept as `> ` lines. Links become their address,
 * emoticons their name, and other markup is dropped, keeping the text.
 */
export function bodyToHtml(html: string, numberOf: (postId: string) => number | undefined = () => undefined): string {
  let s = html.replace(/<div class="bb_code"[^>]*>([\s\S]*?)<\/div>/g, (_, code: string) => code.replace(/\r?\n/g, BREAK))
  s = s.replace(/[\r\n\t]+/g, ' ')
  s = s.replace(/<br\s*\/?>/gi, BREAK)
  // Innermost quotes first, so a quote inside a quote is settled before the outer one.
  const innermost = /<blockquote[^>]*>((?:(?!<blockquote)[\s\S])*?)<\/blockquote>/
  for (let guard = 0; guard < 100 && innermost.test(s); guard++) {
    s = s.replace(innermost, (_, inner: string) => {
      const author = /<div class="bb_quoteauthor"[^>]*>([\s\S]*?)<\/div>/.exec(inner)
      const linked = author ? /href="#c(\d+)"/.exec(author[1]) : null
      const n = linked ? numberOf(linked[1]) : undefined
      if (n !== undefined) return `&gt;&gt;${n}${BREAK}`
      const who = author ? plainText(author[1].replace(/^\s*Originally posted by\s*/i, '')).replace(/:$/, '') : ''
      const text = (author ? inner.replace(author[0], '') : inner).split(BREAK).map(l => l.trim()).filter(l => l)
      const lines = [...(who ? [`${who}:`] : []), ...text]
      return lines.map(l => `&gt; ${l}`).join(BREAK) + BREAK
    })
  }
  s = s.replace(/<span class="bb_spoiler"[^>]*><span>([\s\S]*?)<\/span><\/span>/g, '||$1||')
  s = s.replace(/<img [^>]*?alt="([^"]*)"[^>]*class="emoticon"[^>]*>/g, '$1')
  s = s.replace(/<img [^>]*?src="([^"]*)"[^>]*>/g, (_, src: string) => `${BREAK}${escapeHtml(decodeEntities(src))}${BREAK}`)
  s = s.replace(/<a [^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (all, href: string, text: string) => {
    if (href.startsWith('#')) return text
    const url = linkTarget(href)
    const label = plainText(text)
    return !label || label === url || url.startsWith(label.replace(/\.{3}$/, '')) ? escapeHtml(url) : `${escapeHtml(label)} ${escapeHtml(url)}`
  })
  s = s.replace(/<li[^>]*>/g, `${BREAK}・`)
  s = s.replace(/<\/(?:div|p|ul|ol|h\d)>/g, BREAK).replace(/<(?:div|h\d)[^>]*>/g, BREAK)
  s = stripTags(s)
  const lines = s.split(BREAK).map(l => l.replace(/ {2,}/g, ' ').trim())
  return lines.join('<br>').replace(/(?:<br>){3,}/g, '<br><br>').replace(/^(?:<br>)+|(?:<br>)+$/g, '')
}

/** The name shown for a post: the author, with ★ and a badge such as Developer. */
function authorName(block: string, nameHtml: string): string {
  const name = stripTags(nameHtml).trim() || '名無し'
  const badge = /class="commentthread_workshop_authorbadge"[^>]*>([^<]*)</.exec(block)?.[1].trim()
    ?? (/<img[^>]*title="Officer"/.test(block) ? 'Officer' : undefined)
  return badge ? `${name}★${badge}` : name
}

type ParsedPost = { postId: string, name: string, postedAt?: number, body: string, permlink?: number }
export type ParsedTopic = { title: string, total?: number, posts: ParsedPost[] }

/** Reads the opening post and the comments of one page of a topic. */
export function parseTopic(html: string, topic: string): ParsedTopic | null {
  const opAt = html.indexOf(`id="forum_op_${topic}"`)
  if (opAt < 0) return null
  const footer = html.indexOf('class="forum_op_footer"', opAt)
  const op = html.slice(opAt, footer < 0 ? undefined : footer)
  const title = plainText(new RegExp(`id="forum_op_topic_${topic}"[^>]*>([\\s\\S]*?)</div>`).exec(op)?.[1] ?? '')
  const posts: ParsedPost[] = []
  const opPost: ParsedPost = {
    postId: topic,
    name: authorName(op, /class="[^"]*forum_op_author[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(op)?.[1] ?? ''),
    body: new RegExp(`id="forum_op_content_${topic}"[^>]*>([\\s\\S]*?)</div>\\s*<div class="forum_op_footer">`).exec(html)?.[1] ?? '',
  }
  const opTime = /data-timestamp="(\d+)"/.exec(op)?.[1]
  if (opTime) opPost.postedAt = Number(opTime) * 1000
  posts.push(opPost)

  const starts = [...html.matchAll(/class="commentthread_comment [^"]*"[^>]*id="comment_(\d+)"/g)]
  starts.forEach((m, i) => {
    const block = html.slice(m.index!, starts[i + 1]?.index ?? html.length)
    const id = m[1]
    const text = new RegExp(`id="comment_content_${id}"[^>]*>([\\s\\S]*?)</div>\\s*<div class="comment_footer_ctn">`).exec(block)?.[1]
    if (text === undefined) return
    const post: ParsedPost = {
      postId: id,
      name: authorName(block, /<bdi>([\s\S]*?)<\/bdi>/.exec(block)?.[1] ?? ''),
      body: text,
    }
    const time = /data-timestamp="(\d+)"/.exec(block)?.[1]
    if (time) post.postedAt = Number(time) * 1000
    const permlink = new RegExp(`href="#c${id}">#(\\d+)<`).exec(block)?.[1]
    if (permlink) post.permlink = Number(permlink)
    posts.push(post)
  })
  const total = /([\d,]+)<\/span>\s*comments/.exec(html)?.[1]
  return { title, total: total !== undefined ? Number(total.replace(/,/g, '')) : undefined, posts }
}

/** Numbers parsed posts and turns their bodies into Siki HTML. */
export function toPosts(parsed: ParsedPost[], knownPostIds: (string | undefined)[] = []): Post[] {
  const numbers = numberPosts(parsed.map(p => p.postId), knownPostIds)
  const legacy = !knownPostIds.some(id => id !== undefined)
  const numberOf = (id: string) => {
    const n = numbers.get(id)
    if (n !== undefined || legacy) return n
    const i = knownPostIds.indexOf(id)
    return i < 0 ? undefined : i + 1
  }
  const seen = new Set<string>()
  const posts: Post[] = []
  for (const p of parsed) {
    if (seen.has(p.postId)) continue
    seen.add(p.postId)
    const post: Post = { num: numbers.get(p.postId)!, name: p.name, body: bodyToHtml(p.body, numberOf), postId: p.postId }
    if (p.postedAt) post.postedAt = p.postedAt
    posts.push(post)
  }
  return posts
}

/** Reads the topic rows of one list page. `parse` is ctx.date.parse. */
export function parseTopicList(html: string, parse: (text: string, format: string) => number | undefined): ThreadRow[] {
  const rows: ThreadRow[] = []
  const starts = [...html.matchAll(/data-gidforumtopic="(\d+)"/g)]
  starts.forEach((m, i) => {
    const block = html.slice(m.index!, starts[i + 1]?.index ?? html.length)
    const name = /class="forum_topic_name[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1]
    if (name === undefined) return
    const title = plainText(name.replace(/<span[^>]*>[\s\S]*?<\/span>/g, ''))
    const replies = /class="forum_topic_reply_count"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1]
    const row: ThreadRow = { threadkey: m[1], title: title || m[1], resCount: (parseInt(plainText(replies ?? '').replace(/,/g, '')) || 0) + 1 }
    const tooltip = decodeEntities(/data-tooltip-forum="([^"]*)"/.exec(block)?.[1] ?? '')
    const posted = /Posted by:[\s\S]*?<span class="">([^<]*)<\/span>/.exec(tooltip)?.[1].trim()
    if (posted) {
      for (const format of ['d MMM, yyyy @ h:mma', 'd MMM @ h:mma', 'h:mma']) {
        const at = parse(posted, format)
        if (at !== undefined) {
          row.createdAt = at
          break
        }
      }
    }
    const last = /class="forum_topic_lastpost"[^>]*data-timestamp="(\d+)"/.exec(block)?.[1]
    if (last) row.updatedAt = Number(last) * 1000
    const author = plainText(/class="forum_topic_op"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1] ?? '')
    if (author) row.author = author
    rows.push(row)
  })
  return rows
}

async function getPage(ctx: SiteContext, url: string) {
  const res = await ctx.fetch(url, { headers: { cookie: cookie() } })
  if (res.status === 404) throw ctx.errors.notFound(`${url} was not found`)
  if (res.status !== 200) throw new Error(`HTTP ${res.status} for ${url}`)
  return res
}

const plugin: SitePlugin = {
  resolveUrl(url: URL): SiteRef | null {
    const path = url.pathname
    if (url.hostname === 'store.steampowered.com') {
      const m = /^\/app\/(\d+)(?:\/|$)/.exec(path)
      return m ? { type: 'board', host: HOST, board: appBoard(m[1]) } : null
    }
    if (url.hostname !== HOST) return null
    const comment = /^#c(\d{1,20})$/.exec(url.hash)?.[1]
    const thread = (board: string, threadkey: string): ThreadRef => {
      const ref: ThreadRef = { type: 'thread', host: HOST, board, threadkey }
      return comment && comment !== threadkey ? { ...ref, postId: comment } : ref
    }
    let m = /^\/app\/(\d+)\/discussions\/(\d+)\/(\d+)(?:\/|$)/.exec(path)
    if (m) return thread(appBoard(m[1], m[2]), m[3])
    m = /^\/discussions\/forum\/(\d+)\/(\d+)(?:\/|$)/.exec(path)
    if (m) return thread(`forum_${m[1]}`, m[2])
    m = /^\/app\/(\d+)\/discussions\/(\d+)\/?$/.exec(path)
    if (m) return { type: 'board', host: HOST, board: appBoard(m[1], m[2]) }
    m = /^\/app\/(\d+)(?:\/discussions)?\/?$/.exec(path)
    if (m) return { type: 'board', host: HOST, board: appBoard(m[1]) }
    m = /^\/discussions\/forum\/(\d+)\/?$/.exec(path)
    if (m) return { type: 'board', host: HOST, board: `forum_${m[1]}` }
    return null
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return ORIGIN + (boardPath(ref.board) ?? '/')
    const base = topicBase(ref.board)
    if (!base) return ORIGIN + '/'
    const url = `${ORIGIN}${base}${ref.threadkey}/`
    return ref.postId && ref.postId !== ref.threadkey ? `${url}#c${ref.postId}` : url
  },

  async getBoardInfo(ref: BoardRef, ctx: SiteContext): Promise<BoardInfo> {
    const path = boardPath(ref.board)
    if (!path) throw ctx.errors.notFound(`unknown board ${ref.board}`)
    const { text } = await getPage(ctx, ORIGIN + path)
    const title = plainText(/<title>([\s\S]*?)<\/title>/.exec(text)?.[1] ?? '').replace(/\s*::\s*Steam Community\s*$/, '')
      || plainText(/class="apphub_AppName[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(text)?.[1] ?? '')
    return { title: title || ref.board, noname: '名無し' }
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    const path = boardPath(ref.board)
    if (!path) throw ctx.errors.notFound(`unknown board ${ref.board}`)
    const parse = (text: string, format: string) => ctx.date.parse(text, format)
    const rows: ThreadRow[] = []
    const seen = new Set<string>()
    for (let page = 1; page <= LIST_PAGES; page++) {
      let html: string
      try {
        html = (await getPage(ctx, ORIGIN + path + (page > 1 ? `?fp=${page}` : ''))).text
      } catch (e) {
        if (page === 1) throw e
        ctx.log.warn(`topic list page ${page} of ${ref.board}:`, e)
        break
      }
      const found = parseTopicList(html, parse).filter(r => !seen.has(r.threadkey))
      found.forEach(r => seen.add(r.threadkey))
      rows.push(...found)
      if (found.length < PER_PAGE) break
    }
    return rows
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    const base = topicBase(ref.board)
    if (!base) throw ctx.errors.notFound(`unknown board ${ref.board}`)
    const url = `${ORIGIN}${base}${ref.threadkey}/`
    const known = opts.knownPostIds ?? []
    const withIds = known.some(id => id !== undefined)
    const knownReplies = Math.max(0, opts.knownCount - 1)
    const lastKnown = withIds ? [...known].reverse().find(id => id !== undefined) : undefined

    const load = async (page: number) => {
      const res = await getPage(ctx, page > 1 ? `${url}?ctp=${page}` : url)
      const parsed = parseTopic(res.text, ref.threadkey)
      // Steam answers a deleted topic, or one in another subforum, with the topic list.
      if (!parsed) {
        if (opts.knownCount > 0) throw ctx.errors.gone(`topic ${ref.threadkey} is no longer on Steam`)
        throw ctx.errors.notFound(`topic ${ref.threadkey} was not found in ${ref.board}`)
      }
      return parsed
    }

    // Start at the page holding the last stored comment; read from page 1 when there is
    // none, when Siki asks for the whole thread, or when that comment is not found there.
    let start = !opts.retry && withIds && knownReplies > 0 ? Math.floor((knownReplies - 1) / PER_PAGE) + 1 : 1
    let first = await load(start)
    if (start > 1 && !first.posts.some(p => p.postId === lastKnown)) {
      start = 1
      first = await load(1)
    }
    const pages = Math.max(1, Math.ceil((first.total ?? first.posts.length - 1) / PER_PAGE))
    const parsed = [...first.posts]
    for (let page = start + 1; page <= Math.min(pages, start + MAX_PAGES - 1); page++) {
      parsed.push(...(await load(page)).posts.slice(1))
    }

    if (!opts.retry && withIds) {
      const stored = new Set(known)
      if (parsed.every(p => stored.has(p.postId)) && (first.total === undefined || first.total <= knownReplies)) throw ctx.errors.unchanged()
    }
    return { title: first.title || undefined, posts: toPosts(parsed, withIds ? known : []) }
  },
}

export default plugin
