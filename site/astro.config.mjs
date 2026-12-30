// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { phases, bySlug } from './course.mjs';

const link = (slug) => ({ label: `${bySlug[slug].code}: ${bySlug[slug].title.replace(/^[A-Z]\d+:\s*/, '')}`, slug });
// A phase with one exercise, such as a milestone, is a plain link rather than a group of one.
const sidebar = phases().map((p) => (p.slugs.length === 1 ? link(p.slugs[0]) : { label: p.label, items: p.slugs.map(link) }));

// https://astro.build/config
export default defineConfig({
	site: 'https://rootkitlings.com',
	integrations: [
		starlight({
			title: 'Rootkitlings',
			description: 'Build a Linux kernel rootkit one mechanism at a time. For education and authorized testing only.',
			components: {
				Hero: './src/components/Hero.astro',
				SiteTitle: './src/components/SiteTitle.astro',
				SocialIcons: './src/components/SiteLinks.astro',
				PageTitle: './src/components/PageTitle.astro',
				ThemeSelect: './src/components/ThemeSelect.astro',
			},
			customCss: ['./src/styles/custom.css'],
			favicon: '/favicon.svg',
			head: [
				{ tag: 'link', attrs: { rel: 'preload', href: '/fonts/figtree.woff2', as: 'font', type: 'font/woff2', crossorigin: true } },
				{ tag: 'meta', attrs: { property: 'og:image', content: 'https://rootkitlings.com/card.png' } },
				{ tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
				{ tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
				{ tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
				{ tag: 'meta', attrs: { name: 'twitter:image', content: 'https://rootkitlings.com/card.png' } },
				{ tag: 'script', attrs: { src: '/rk-exercise.js', defer: true } },
			],
			sidebar: [{ label: 'Get started', link: '/start/' }, ...sidebar],
		}),
	],
});
