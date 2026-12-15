/**
 * The branded HTML shell every MakeXYZ email is sent in.
 *
 * Styling follows the frontend's STYLE_GUIDE.md (makexyz-app): the `canvas`
 * page colour behind a white `surface` card with a `line` border, `ink` text,
 * `ink-muted` secondary text, magenta `accent` buttons and links, Plus Jakarta
 * Sans with system fallbacks. Email clients ignore stylesheets and external
 * fonts unevenly, so everything here is inline styles on tables - the only
 * layout every client (Outlook included) renders the same way. Keep it that
 * way: no <style> blocks, no flexbox/grid, no SVG.
 *
 * The logo (resources/email/makexyz-logo.png, rendered from the frontend's
 * public/brand/makexyz-logo.svg) is embedded in the message as an inline
 * image, so it shows without loading anything remote - in every client and
 * in local development.
 *
 * Build a body from the block helpers below (each escapes its own text) and
 * pass it to renderEmail. The plain-text part stays each mail's own.
 */
import app from '@adonisjs/core/services/app'
import type { Message } from '@adonisjs/mail'

const COLORS = {
  canvas: '#f3f7fb',
  surface: '#ffffff',
  sunken: '#ecf1f4',
  ink: '#1c242f',
  muted: '#5a6b79',
  line: '#dfe3e7',
  accent: '#ca2478',
  accentSoft: '#fff0f5',
  warning: '#b45309',
  warningSoft: '#fff7e6',
}

const FONT =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"

/** Logo shown at 160 x 43 (the PNG is 3x for high-density screens). */
const LOGO_PATH = 'resources/email/makexyz-logo.png'
const LOGO_WIDTH = 160
const LOGO_HEIGHT = 43

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/** Escaped text with its line breaks kept. */
function multiline(value: string): string {
  return escapeHtml(value).replaceAll('\n', '<br>')
}

/* ------------------------------------------------------------------------ */
/* Blocks                                                                     */
/* ------------------------------------------------------------------------ */

/** A body paragraph. `muted` for secondary notes (ink-muted, smaller). */
export function paragraph(text: string, options: { muted?: boolean } = {}): string {
  const style = options.muted
    ? `margin:0 0 16px;font-size:14px;line-height:20px;color:${COLORS.muted};`
    : `margin:0 0 16px;font-size:16px;line-height:24px;color:${COLORS.ink};`
  return `<p style="${style}">${multiline(text)}</p>`
}

/**
 * The email's main action - the frontend's btn-primary: magenta, white
 * 600-weight text, 4px radius. A table cell button, so Outlook draws it too.
 */
export function button(label: string, url: string): string {
  return [
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">',
    '<tr>',
    `<td bgcolor="${COLORS.accent}" style="border-radius:4px;background-color:${COLORS.accent};">`,
    `<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:4px;">${escapeHtml(label)}</a>`,
    '</td>',
    '</tr>',
    '</table>',
  ].join('')
}

/** The raw link under a button, for clients that block it or plain copy-paste. */
export function fallbackLink(url: string): string {
  return `<p style="margin:0 0 16px;font-size:13px;line-height:18px;color:${COLORS.muted};">If the button doesn’t work, copy this link into your browser:<br><a href="${escapeHtml(url)}" target="_blank" style="color:${COLORS.accent};word-break:break-all;">${escapeHtml(url)}</a></p>`
}

/** A quoted message - a sunken panel with a magenta rule. */
export function quote(from: string, body: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;"><tr><td style="background-color:${COLORS.sunken};border-left:3px solid ${COLORS.accent};border-radius:4px;padding:12px 16px;font-size:15px;line-height:22px;color:${COLORS.ink};"><strong style="font-weight:700;">${escapeHtml(from)}</strong><br>${multiline(body)}</td></tr></table>`
}

/** A highlighted notice (e.g. a moderator's warning) - warning-soft panel. */
export function notice(text: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;"><tr><td style="background-color:${COLORS.warningSoft};border-radius:4px;padding:12px 16px;font-size:15px;line-height:22px;color:${COLORS.ink};">${multiline(text)}</td></tr></table>`
}

/** A bulleted list. */
export function list(items: string[]): string {
  return `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:22px;color:${COLORS.ink};">${items
    .map((item) => `<li style="margin:0 0 4px;">${multiline(item)}</li>`)
    .join('')}</ul>`
}

/** A small section heading inside the card (heading style, 700 weight). */
export function subheading(text: string): string {
  return `<p style="margin:8px 0 8px;font-size:16px;line-height:24px;font-weight:700;color:${COLORS.ink};">${escapeHtml(text)}</p>`
}

export interface TableColumn {
  label: string
  align?: 'left' | 'right'
}

/**
 * A data table in the frontend's table style: sunken header row with
 * 600-weight sentence-case headers, line dividers, numbers right-aligned in
 * tabular figures. Cells are plain text (escaped). An optional footer row
 * (e.g. a total) is drawn bold above a stronger rule.
 */
export function table(
  columns: TableColumn[],
  rows: string[][],
  footer?: { label: string; value: string }
): string {
  const cell = (value: string, align: string, extra = '') =>
    `<td align="${align}" style="padding:10px 12px;border-top:1px solid ${COLORS.line};font-size:14px;line-height:20px;color:${COLORS.ink};font-variant-numeric:tabular-nums;${extra}">${multiline(value)}</td>`
  const head = columns
    .map(
      (column) =>
        `<th align="${column.align ?? 'left'}" style="padding:8px 12px;background-color:${COLORS.sunken};font-size:13px;line-height:18px;font-weight:600;color:${COLORS.muted};">${escapeHtml(column.label)}</th>`
    )
    .join('')
  const body = rows
    .map(
      (row) =>
        `<tr>${row.map((value, index) => cell(value, columns[index]?.align ?? 'left')).join('')}</tr>`
    )
    .join('')
  const foot = footer
    ? `<tr><td colspan="${columns.length - 1}" style="padding:12px;border-top:2px solid ${COLORS.ink};font-size:15px;line-height:22px;font-weight:700;color:${COLORS.ink};">${escapeHtml(footer.label)}</td><td align="right" style="padding:12px;border-top:2px solid ${COLORS.ink};font-size:15px;line-height:22px;font-weight:700;color:${COLORS.ink};font-variant-numeric:tabular-nums;white-space:nowrap;">${escapeHtml(footer.value)}</td></tr>`
    : ''
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border:1px solid ${COLORS.line};border-radius:8px;border-collapse:separate;overflow:hidden;"><tr>${head}</tr>${body}${foot}</table>`
}

/* ------------------------------------------------------------------------ */
/* Shell                                                                      */
/* ------------------------------------------------------------------------ */

export interface EmailContent {
  /** The card's title (display style: 800 weight). */
  heading: string
  /** Hidden inbox preview text shown after the subject. */
  preheader: string
  /** Blocks built with the helpers above, in order. */
  body: string[]
  /** Small print under the card - why this email was sent. Optional. */
  footnote?: string
}

/** Builds the branded HTML document. The logo is referenced by its cid. */
export function emailDocument(content: EmailContent, logoCid: string): string {
  const { heading, preheader, body, footnote } = content
  const year = new Date().getFullYear()
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    '<meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(heading)}</title>`,
    '</head>',
    `<body style="margin:0;padding:0;background-color:${COLORS.canvas};font-family:${FONT};-webkit-font-smoothing:antialiased;">`,
    // Inbox preview text, hidden in the message itself.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.canvas}" style="background-color:${COLORS.canvas};">`,
    '<tr><td align="center" style="padding:32px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">',
    // Logo on the canvas, above the card.
    `<tr><td style="padding:0 4px 24px;"><img src="cid:${logoCid}" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" alt="makexyz" style="display:block;border:0;outline:none;width:${LOGO_WIDTH}px;height:${LOGO_HEIGHT}px;"></td></tr>`,
    // The card.
    `<tr><td bgcolor="${COLORS.surface}" style="background-color:${COLORS.surface};border:1px solid ${COLORS.line};border-radius:8px;padding:32px;font-family:${FONT};">`,
    `<h1 style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:800;letter-spacing:-0.01em;color:${COLORS.ink};">${escapeHtml(heading)}</h1>`,
    ...body,
    '</td></tr>',
    // Footer on the canvas.
    `<tr><td style="padding:24px 4px 0;font-family:${FONT};font-size:13px;line-height:18px;color:${COLORS.muted};">`,
    footnote ? `<p style="margin:0 0 8px;">${multiline(footnote)}</p>` : '',
    `<p style="margin:0;">© ${year} MakeXYZ · Instant quotes and on-demand manufacturing</p>`,
    '</td></tr>',
    '</table>',
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n')
}

/** Content-ID the embedded logo is referenced by (`cid:` in the img src). */
const LOGO_CID = 'makexyz-logo@makexyz.com'

/** Embeds the logo in `message` and sets its branded HTML body. */
export function renderEmail(message: Message, content: EmailContent) {
  message.embed(app.makePath(LOGO_PATH), LOGO_CID, {
    filename: 'makexyz-logo.png',
    contentType: 'image/png',
  })
  message.html(emailDocument(content, LOGO_CID))
}
