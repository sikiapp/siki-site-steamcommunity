import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { createTestContext, readManifest, runResolveUrl, runThread, runThreadList } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin, { bodyToHtml, cookie, linkTarget } from '../src/index'

// board.html is a small hand-written topic list in the shape of Steam's page. Topic pages
// are built by topicPage() below in the shape of Steam's markup.
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8')
const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []

const board = { type: 'board', host: 'steamcommunity.com', board: 'app_730' } as const
const thread = { type: 'thread', host: 'steamcommunity.com', board: 'app_730', threadkey: '500' } as const
const TOPIC = 'https://steamcommunity.com/app/730/discussions/0/500/'

type Comment = { id: string, n: number, name?: string, text?: string, time?: number, badge?: string }

function topicPage(total: number, comments: Comment[]): string {
  const body = comments.map(c => `
	<div data-panel="{&quot;flow-children&quot;:&quot;row&quot;}" class="commentthread_comment responsive_body_text   " id="comment_${c.id}" style="">
		<div class="commentthread_comment_content">
			<div class="commentthread_comment_author">
				<div class="author_name_group"><div class="flex_row">
					<a class="hoverunderline commentthread_author_link " href="https://steamcommunity.com/id/x" data-miniprofile="1">
						<bdi>${c.name ?? `user${c.n}`}<span class="forum_author_action_pulldown"></span></bdi></a>
					${c.badge ? `<span class="commentthread_workshop_authorbadge">${c.badge}</span>` : ''}
					<img src="https://community.fastly.steamstatic.com/public/images/skin_1/icon_InLibrary.png" class="inlibrary" title="has Counter-Strike 2">
				</div>
				<div class="commentthread_comment_timestamp" title="x" data-timestamp="${c.time ?? 1791528900 + c.n}">
					9 Oct @ 3:55pm&nbsp;
				</div></div>
			</div>
			<div class="commentthread_comment_text" id="comment_content_${c.id}">
				${c.text ?? `comment ${c.n}`}			</div>
			<div class="comment_footer_ctn">
				<div></div>
				<div class="forum_comment_permlink">
					<span class="forum_comment_moderate"></span>
					<a data-panel="{&quot;focusable&quot;:false}" href="#c${c.id}">#${c.n}</a>
				</div>
			</div>
		</div>
	</div>`).join('\n')
  return `<!DOCTYPE html><html><head><title>Topic :: Counter-Strike 2 General Discussions</title></head><body>
	<div data-panel="{&quot;type&quot;:&quot;PanelGroup&quot;}" class="forum_op " id="forum_op_500">
		<div class="forum_op_header commentthread_comment_author" id="forum_op_header_500">
			<div class="authorline author_name_group"><div class="flex_row">
				<a class="hoverunderline forum_op_author " href="https://steamcommunity.com/id/op" data-miniprofile="2">
					Valve &amp; Friends<span class="forum_author_action_pulldown"></span></a>
				<img src="https://community.fastly.steamstatic.com/public/images/skin_1/officer.png" title="Officer">
			</div></div>
			<div class="date commentthread_comment_timestamp" title="9 October, 2026 @ 3:53:37 pm JST" data-timestamp="1791528817">9 Oct @ 3:53pm</div>
		</div>
		<div class="topic" id="forum_op_topic_500">
			Patch notes &amp; feedback		</div>
		<div class="content" id="forum_op_content_500">
			Line one<br>Read <a class="bb_link" href="https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2" target="_blank">the notes</a>		</div>
		<div class="forum_op_footer"><div></div></div>
	</div>
	<div class="forum_paging_summary ellipsis">Showing <span id="x_pagestart">1</span>-<span id="x_pageend">50</span> of <span id="x_total">${total.toLocaleString('en-US')}</span> comments</div>
	<div class="commentthread_comments" id="commentthread_ForumTopic_1_2_500_posts">${body}
	</div></body></html>`
}

const comments = (from: number, to: number): Comment[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: String(9000 + from + i), n: from + i }))

test('package.json is a valid manifest', () => {
  assert.deepEqual(readManifest(join(__dirname, '..')).errors, [])
  assert.deepEqual(domains, ['steamcommunity.com', 'store.steampowered.com'])
})

test('discussion, forum and store URLs resolve to boards and topics', async () => {
  const c = createTestContext()
  const resolve = async (url: string) => {
    const { ref, error } = await runResolveUrl(plugin, url, c, domains)
    assert.equal(error, undefined, url)
    return ref
  }
  for (const url of [
    'https://steamcommunity.com/app/730/discussions/',
    'https://steamcommunity.com/app/730/discussions/0/',
    'https://steamcommunity.com/app/730',
    'https://store.steampowered.com/app/730/CounterStrike_2/',
  ]) assert.deepEqual(await resolve(url), board, url)
  assert.deepEqual(await resolve('https://steamcommunity.com/app/730/discussions/1/'), { ...board, board: 'app_730_1' })
  assert.deepEqual(await resolve('https://steamcommunity.com/discussions/forum/0/'), { ...board, board: 'forum_0' })
  assert.deepEqual(await resolve('https://steamcommunity.com/app/730/discussions/0/500/'), thread)
  assert.deepEqual(await resolve('https://steamcommunity.com/app/730/discussions/0/500/?ctp=3#c9012'), { ...thread, postId: '9012' })
  assert.deepEqual(await resolve('https://steamcommunity.com/app/730/discussions/1/500'), { ...thread, board: 'app_730_1' })
  assert.deepEqual(await resolve('https://steamcommunity.com/discussions/forum/12/500/'), { ...thread, board: 'forum_12' })
  assert.equal(await resolve('https://steamcommunity.com/id/someone'), null)
  assert.equal(await resolve('https://store.steampowered.com/'), null)
  assert.equal(c.requests.length, 0)
})

test('buildUrl gives the list and topic pages, with the comment anchor', () => {
  assert.equal(plugin.buildUrl(board), 'https://steamcommunity.com/app/730/discussions/')
  assert.equal(plugin.buildUrl({ ...board, board: 'app_730_1' }), 'https://steamcommunity.com/app/730/discussions/1/')
  assert.equal(plugin.buildUrl({ ...board, board: 'forum_0' }), 'https://steamcommunity.com/discussions/forum/0/')
  assert.equal(plugin.buildUrl(thread), TOPIC)
  assert.equal(plugin.buildUrl({ ...thread, postId: '9012' }), `${TOPIC}#c9012`)
  assert.equal(plugin.buildUrl({ ...thread, postId: '500' }), TOPIC)
  assert.equal(plugin.buildUrl({ ...thread, board: 'forum_12' }), 'https://steamcommunity.com/discussions/forum/12/500/')
})

test('the cookie asks for English, the local time zone and 50 per page', () => {
  const now = new Date()
  assert.equal(cookie(now), `Steam_Language=english; timezoneOffset=${-now.getTimezoneOffset() * 60},0; rgDiscussionPrefs=%7B%22cTopicsPerPage%22%3A50%2C%22cTopicRepliesPerPage%22%3A50%7D`)
})

test('the topic list becomes thread rows and the board title comes from the page', async () => {
  const now = new Date(2026, 11, 12, 17, 0)
  const c = createTestContext({ now, routes: { 'https://steamcommunity.com/app/730/discussions/': fixture('board.html') } })
  const { rows, warnings } = await runThreadList(plugin, board, c)
  assert.deepEqual(warnings, [])
  assert.deepEqual(rows, [
    {
      threadkey: '100', title: 'Deathmatch bots & players', resCount: 1205,
      createdAt: new Date(2026, 11, 12, 16, 19).getTime(), updatedAt: 1797061954000, author: 'Daniel & co',
    },
    {
      threadkey: '200', title: 'Talon Trade', resCount: 1,
      createdAt: new Date(2025, 3, 14, 9, 5).getTime(), updatedAt: 1744589111000, author: 'SkinBazaar',
    },
  ])
  assert.equal(c.requests.length, 1, 'a short list is one page')
  assert.match(String(c.requests[0].init.headers?.cookie), /^Steam_Language=english;/)
  assert.deepEqual(await plugin.getBoardInfo!(board, c), { title: 'Counter-Strike 2 General Discussions', noname: '名無し' })
})

test('a topic is read page by page; quotes of comments become >>n', async () => {
  const first = comments(1, 50)
  first[2] = { ...first[2], name: 'Dev', badge: 'Developer', text: '<blockquote class="bb_blockquote with_author"><div class="bb_quoteauthor">Originally posted by <b><a href="#c9001">user1</a></b>:</div>inner</blockquote>agreed <img src="https://community.fastly.steamstatic.com/economy/emoticon/steamhappy" alt=":steamhappy:" class="emoticon">' }
  const second = comments(51, 52)
  second[1] = { ...second[1], text: '<blockquote class="bb_blockquote with_author"><div class="bb_quoteauthor">Originally posted by <b>Valve</b>:</div>Line one<br>Line two</blockquote>Spoiler: <span class="bb_spoiler"><span>it works</span></span>' }
  const c = createTestContext({ routes: { [TOPIC]: topicPage(52, first), [`${TOPIC}?ctp=2`]: topicPage(52, second) } })
  const { page, text: dat, warnings } = await runThread(plugin, thread, c)
  assert.deepEqual(warnings, [])
  assert.equal(page.title, 'Patch notes & feedback')
  assert.equal(page.posts.length, 53)
  assert.deepEqual(page.posts.map(p => p.num), Array.from({ length: 53 }, (_, i) => i + 1))
  assert.deepEqual(page.posts[0], {
    num: 1, name: 'Valve &amp; Friends★Officer', postId: '500', postedAt: 1791528817000,
    body: 'Line one<br>Read the notes https://example.com/a?b=1&amp;c=2',
  })
  assert.deepEqual(page.posts[3], { num: 4, name: 'Dev★Developer', postId: '9003', postedAt: 1791528903000, body: '&gt;&gt;2<br>agreed :steamhappy:' })
  assert.equal(page.posts[52].body, '&gt; Valve:<br>&gt; Line one<br>&gt; Line two<br>Spoiler: ||it works||')
  assert.equal(page.posts[52].postId, '9052')
  assert.match(dat.split('\n')[1], /<>9001$/, 'the comment id is the last column')
})

test('an update reads from the page holding the last stored comment', async () => {
  const known = ['500', ...comments(1, 60).map(c => c.id)]
  const c = createTestContext({ routes: { [`${TOPIC}?ctp=2`]: topicPage(62, comments(51, 62)) } })
  const { page } = await runThread(plugin, thread, c, { knownCount: 61, knownPostIds: known })
  assert.deepEqual(c.requests.map(r => r.url), [`${TOPIC}?ctp=2`])
  assert.deepEqual(page.posts.map(p => p.num), [1, ...Array.from({ length: 12 }, (_, i) => 51 + i + 1)])
  assert.deepEqual(page.posts.slice(-2).map(p => p.postId), ['9061', '9062'])
})

test('a comment deleted on Steam keeps the stored numbers', async () => {
  // 9003 is gone, so Steam shows #3 for 9004; the stored numbers do not move.
  const known = ['500', '9001', '9002', '9003', '9004']
  const now = [{ id: '9001', n: 1 }, { id: '9002', n: 2 }, { id: '9004', n: 3 }, { id: '9005', n: 4 }]
  const c = createTestContext({ routes: { [TOPIC]: topicPage(4, now) } })
  const { page } = await runThread(plugin, thread, c, { knownCount: 5, knownPostIds: known })
  assert.deepEqual(page.posts.map(p => [p.num, p.postId]), [[1, '500'], [2, '9001'], [3, '9002'], [5, '9004'], [6, '9005']])
})

test('the last stored comment missing from its page means reading from page 1', async () => {
  const known = ['500', ...comments(1, 51).map(c => c.id)]
  const c = createTestContext({ routes: {
    [TOPIC]: topicPage(50, comments(1, 50)),
    [`${TOPIC}?ctp=2`]: topicPage(50, []),
  } })
  await assert.rejects(runThread(plugin, thread, c, { knownCount: 52, knownPostIds: known }), /unchanged|not changed/i)
  assert.deepEqual(c.requests.map(r => r.url), [`${TOPIC}?ctp=2`, TOPIC])
})

test('no new comment is unchanged; retry and a log without ids read everything', async () => {
  const known = ['500', ...comments(1, 3).map(c => c.id)]
  const routes = { [TOPIC]: topicPage(3, comments(1, 3)) }
  await assert.rejects(runThread(plugin, thread, createTestContext({ routes }), { knownCount: 4, knownPostIds: known }), /unchanged|not changed/i)
  const retry = await runThread(plugin, thread, createTestContext({ routes }), { knownCount: 4, knownPostIds: known, retry: true })
  assert.equal(retry.page.posts.length, 4)
  const legacy = await runThread(plugin, thread, createTestContext({ routes }), { knownCount: 4, knownPostIds: [undefined, undefined, undefined, undefined] })
  assert.deepEqual(legacy.page.posts.map(p => p.num), [1, 2, 3, 4])
})

test('a topic Steam no longer shows is not found, or gone once stored', async () => {
  const list = { status: 200, url: 'https://steamcommunity.com/app/730/discussions/0/', text: fixture('board.html') }
  await assert.rejects(runThread(plugin, thread, createTestContext({ routes: { [TOPIC]: list } })), /not found/i)
  const stored = runThread(plugin, thread, createTestContext({ routes: { [TOPIC]: list } }), { knownCount: 2, knownPostIds: ['500', '9001'] })
  await assert.rejects(stored, (e: Error & { code?: string }) => /gone|no longer/i.test(`${e.code} ${e.message}`))
})

test('links leave the link filter; nested quotes keep the inner one in the outer text', () => {
  assert.equal(linkTarget('https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fexample.com%2F'), 'https://example.com/')
  assert.equal(linkTarget('https://store.steampowered.com/app/730/'), 'https://store.steampowered.com/app/730/')
  const nested = '<blockquote class="bb_blockquote"><blockquote class="bb_blockquote with_author"><div class="bb_quoteauthor">Originally posted by <b><a href="#c7">a</a></b>:</div>x</blockquote>y</blockquote>z'
  assert.equal(bodyToHtml(nested, id => (id === '7' ? 4 : undefined)), '&gt; &gt;&gt;4<br>&gt; y<br>z')
  assert.equal(bodyToHtml('<ul class="bb_ul"><li>a</li><li>b</li></ul>c'), '・a<br>・b<br>c')
  assert.equal(bodyToHtml('<img src="https://images.steamusercontent.com/x.png">'), 'https://images.steamusercontent.com/x.png')
})
