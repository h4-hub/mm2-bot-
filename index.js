const { Client, GatewayIntentBits, EmbedBuilder, Partials, REST, Routes, SlashCommandBuilder } = require('discord.js');
const axios = require('axios');
const cheerio = require('cheerio');
const puppeteer = require('puppeteer');
const express = require('express');
require('dotenv').config();

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
  partials: [Partials.Channel]
});

let allItems = new Map();
let originalNames = new Map();
let imageMap = new Map();
let startupTime = Date.now();

const SUPREME_VALUES_URLS = [
  'https://supremevalues.com/mm2/sets',
  'https://supremevalues.com/mm2/uniques',
  'https://supremevalues.com/mm2/evos',
  'https://supremevalues.com/mm2/ancients',
  'https://supremevalues.com/mm2/vintages',
  'https://supremevalues.com/mm2/chromas',
  'https://supremevalues.com/mm2/godlies',
  'https://supremevalues.com/mm2/legendaries',
  'https://supremevalues.com/mm2/rares',
  'https://supremevalues.com/mm2/uncommons',
  'https://supremevalues.com/mm2/commons',
  'https://supremevalues.com/mm2/pets',
  'https://supremevalues.com/mm2/misc',
  'https://supremevalues.com/mm2/untradables'
];

const MM2_VALUES_URLS = [
  'https://www.mm2values.com/?p=ancient',
  'https://www.mm2values.com/?p=godly',
  'https://www.mm2values.com/?p=chroma',
  'https://www.mm2values.com/?p=unique',
  'https://www.mm2values.com/?p=legend',
  'https://www.mm2values.com/?p=rare',
  'https://www.mm2values.com/?p=uncommon',
  'https://www.mm2values.com/?p=common',
  'https://www.mm2values.com/?p=vintage',
  'https://www.mm2values.com/?p=pets',
  'https://www.mm2values.com/?p=misc'
];

function normalizeName(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/gi, '');
}

function extractTypeFromURL(url) {
  const clean = url.toLowerCase();
  if (clean.includes('ancient')) return 'Ancient';
  if (clean.includes('vintage')) return 'Vintage';
  if (clean.includes('godly')) return 'Godly';
  if (clean.includes('legend')) return 'Legendary';
  if (clean.includes('rare')) return 'Rare';
  if (clean.includes('uncommon')) return 'Uncommon';
  if (clean.includes('common')) return 'Common';
  if (clean.includes('chroma')) return 'Chroma';
  if (clean.includes('unique')) return 'Unique';
  if (clean.includes('pet')) return 'Pet';
  if (clean.includes('misc')) return 'Misc';
  if (clean.includes('evo')) return 'Evo';
  if (clean.includes('set')) return 'Set';
  return 'Unknown';
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function scrapeSupremeValues(url) {
  let browser;
  try {
    console.log(`📥 Scraping ${url} with Puppeteer...`);
    
    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu'
      ]
    });

    const page = await browser.newPage();
    
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    await page.goto(url, {
      waitUntil: 'networkidle0',
      timeout: 30000
    });

    await page.waitForSelector('.itemcolumn', { timeout: 10000 });

    const html = await page.content();
    await browser.close();

    const $ = cheerio.load(html);
    const items = [];
    const type = extractTypeFromURL(url);

    $('.itemcolumn').each((_, el) => {
      const name = $(el).find('.itemhead').first().text().trim().replace(/\s+<img.*$/i, '');
      const value = $(el).find('.itemvalue').first().text().trim();
      const stability = $(el).find('.itemstability').first().text().trim();
      const origin = $(el).find('.itemorigin').first().text().trim();
      
      const bodyText = $(el).find('.itembody').text();
      const demandMatch = bodyText.match(/Demand\s*-\s*(\d+)/);
      const rarityMatch = bodyText.match(/Rarity\s*-\s*(\d+)/);

      if (name && value) {
        items.push({
          name,
          value,
          demand: demandMatch ? demandMatch[1] : 'N/A',
          rarity: rarityMatch ? rarityMatch[1] : 'N/A',
          stability: stability || 'N/A',
          origin: origin || 'N/A',
          obtained: 'N/A',
          type,
          source: 'Supreme Values'
        });
      }
    });

    console.log(`✅ Scraped ${items.length} items from ${url}`);
    return items;

  } catch (err) {
    console.error(`❌ Failed Supreme Values (${url}): ${err.message}`);
    if (browser) await browser.close();
    return [];
  }
}

async function scrapeMM2Values(url) {
  try {
    const { data } = await axios.get(url);
    const $ = cheerio.load(data);
    const type = extractTypeFromURL(url);
    const items = [];

    $('.stackable').each((_, el) => {
      const name = $(el).find('b').first().text().trim();
      const valueMatch = $(el).html().match(/Value:\s*([\d,]+)/);
      const img = $(el).find('img').attr('src');

      if (name && valueMatch) {
        const norm = normalizeName(name);
        if (img && !imageMap.has(norm)) {
          imageMap.set(norm, img.startsWith('http') ? img : `https://www.mm2values.com/${img}`);
        }

        items.push({
          name,
          value: valueMatch[1].trim(),
          type,
          source: 'MM2 Values'
        });
      }
    });

    return items;
  } catch (err) {
    console.error(`❌ Failed MM2 Values (${url}): ${err.message}`);
    return [];
  }
}

const app = express();
app.get('/', (_, res) => res.send('✅ MM2 Bot is running.'));
app.get('/ping', (_, res) => {
  const uptimeSeconds = Math.floor((Date.now() - startupTime) / 1000);
  const minutes = Math.floor(uptimeSeconds / 60);
  const seconds = uptimeSeconds % 60;
  const html = `
    <html>
    <head><title>MM2 Bot Status</title></head>
    <body style="font-family:sans-serif; text-align:center;">
      <h1>✅ MM2 Bot is running</h1>
      <p><strong>Uptime:</strong> ${minutes}m ${seconds}s</p>
      <p><strong>Total Items Loaded:</strong> ${allItems.size}</p>
    </body>
    </html>
  `;
  res.send(html);
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  console.log(`🌍 Web server running on port ${PORT}`);
});

async function scrapeAll() {
  let supremeCount = 0;
  let mm2Count = 0;

  console.log('📥 Scraping Supreme Values with Puppeteer...');
  for (const url of SUPREME_VALUES_URLS) {
    const items = await scrapeSupremeValues(url);
    supremeCount += items.length;
    for (const item of items) {
      const key = normalizeName(item.name);
      if (!allItems.has(key)) {
        allItems.set(key, []);
        originalNames.set(key, item.name);
      }
      allItems.get(key).push(item);
    }
    await delay(3000);
  }

  console.log('📥 Scraping MM2 Values...');
  for (const url of MM2_VALUES_URLS) {
    const items = await scrapeMM2Values(url);
    mm2Count += items.length;
    for (const item of items) {
      const key = normalizeName(item.name);
      if (!allItems.has(key)) {
        allItems.set(key, []);
        originalNames.set(key, item.name);
      }
      allItems.get(key).push(item);
    }
    await delay(1000);
  }

  client.user.setPresence({
    activities: [{ name: `Status | Active`, type: 0 }],
    status: 'online'
  });

  console.log(`✅ Scraping complete:\n🔷 Supreme Values: ${supremeCount}\n🔶 MM2 Values: ${mm2Count}\n📦 Total Items: ${allItems.size}`);
}

client.once('ready', async () => {
  console.log(`✅ Bot is online as ${client.user.tag}`);
  try {
    await scrapeAll();
  } catch (err) {
    console.log('❌ Scraping failed during startup');
    client.user.setPresence({
      activities: [{ name: `Status | Inactive`, type: 0 }],
      status: 'idle'
    });
  }

  const commands = [
    new SlashCommandBuilder()
      .setName('value')
      .setDescription('Get item value')
      .addStringOption(opt =>
        opt.setName('item').setDescription('Item name').setRequired(true)
      )
  ];

  const rest = new REST({ version: '10' }).setToken(process.env.BOT_TOKEN);
  await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
  console.log('✅ Slash command /value registered');
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== 'value') return;

  const raw = interaction.options.getString('item');
  const input = normalizeName(raw);
  const items = allItems.get(input);

  if (!items) {
    return interaction.reply({ content: `❌ No data found for **${raw}**.`, flags: 64 });
  }

  const displayName = originalNames.get(input) || raw;
  const embed = new EmbedBuilder().setTitle(displayName);
  const values = {};
  let type = 'N/A';

  for (const i of items) {
    values[i.source] = i.value;
    if (i.type && i.type !== 'Unknown') type = i.type;
  }

  const valArr = Object.entries(values);
  const unique = [...new Set(valArr.map(([, val]) => val))];

  if (unique.length === 1) {
    embed.addFields({ name: 'Value', value: `${unique[0]} (All sources)`, inline: true });
  } else {
    valArr.forEach(([src, val]) => {
      embed.addFields({ name: `${src}`, value: val, inline: true });
    });
  }

  embed.addFields({ name: 'Rarity', value: type, inline: true });
  const image = imageMap.get(input);
  if (image) embed.setThumbnail(image);
  embed.setColor('#ef0505').setFooter({ text: 'MM2 Value Bot' });

  await interaction.reply({ embeds: [embed], flags: 64 });
});

client.login(process.env.BOT_TOKEN);
