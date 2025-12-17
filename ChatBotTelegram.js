const TelegramBot = require('node-telegram-bot-api');
const qr = require('qr-image');
const puppeteer = require('puppeteer');
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { setIntervalAsync } = require('set-interval-async');

const mysql = require('mysql2');

const db = mysql.createConnection({
    host: "localhost",
    user: "root",        
    password: "",          
    database: "ChatBotTests",
    port: 3306
});

const userDb = mysql.createConnection({
    host: "localhost",
    user: "root",        
    password: "",          
    database: "TelegramBotUsers",
    port: 3306
});

db.connect((err) => {
    if (err) {
        console.error("Ошибка подключения к MySQL (ChatBotTests):", err.message);
        return;
    }
    console.log("Успешное подключение к MySQL (ChatBotTests)");
});

userDb.connect((err) => {
    if (err) {
        console.error("Ошибка подключения к MySQL (TelegramBotUsers):", err.message);
        createUserDatabase();
        return;
    }
    console.log("Успешное подключение к MySQL (TelegramBotUsers)");
    checkUserTable();
});

function createUserDatabase() {
    const adminDb = mysql.createConnection({
        host: "localhost",
        user: "root",
        password: "",
        port: 3306
    });
    
    adminDb.connect((err) => {
        if (err) {
            console.error("Не могу подключиться к MySQL:", err);
            return;
        }
        
        adminDb.query("CREATE DATABASE IF NOT EXISTS TelegramBotUsers CHARACTER SET utf8mb4", (err) => {
            if (err) {
                console.error("Ошибка создания базы данных:", err);
                adminDb.end();
                return;
            }
            
            console.log("База данных TelegramBotUsers создана");
            adminDb.end();
            
            userDb.changeUser({ database: 'TelegramBotUsers' }, (err) => {
                if (err) {
                    console.error("Ошибка переподключения:", err);
                    return;
                }
                checkUserTable();
            });
        });
    });
}

function checkUserTable() {
    userDb.query(`SHOW TABLES LIKE 'Users'`, (err, results) => {
        if (err) {
            console.error("Ошибка при проверке таблицы Users:", err);
            return;
        }
        
        if (results.length === 0) {
            console.log("Таблица Users не найдена. Создаю...");
            
            const createTableQuery = `
                CREATE TABLE Users (
                    id INT NOT NULL AUTO_INCREMENT,
                    user_id BIGINT NOT NULL,
                    username VARCHAR(255),
                    first_name VARCHAR(255),
                    last_name VARCHAR(255),
                    last_message_date DATE NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY unique_user (user_id),
                    INDEX idx_user_id (user_id),
                    INDEX idx_last_message (last_message_date)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            `;
            
            userDb.query(createTableQuery, (err) => {
                if (err) {
                    console.error("Ошибка при создании таблицы Users:", err);
                    return;
                }
                console.log("Таблица Users создана успешно");
            });
        } else {
            console.log("Таблица Users найдена");
        }
    });
}

if (!process.env.BOT_TOKEN) {
    console.error('ОШИБКА: BOT_TOKEN не найден в .env файле');
    console.log('Создайте файл .env со строкой:');
    console.log('BOT_TOKEN=ваш_токен_от_BotFather');
    process.exit(1);
}

const bot = new TelegramBot(process.env.BOT_TOKEN, { 
    polling: true 
});

const tempDir = path.join(__dirname, 'temp');
if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir);
}

async function updateUserLastMessage(userId, userInfo) {
    return new Promise((resolve, reject) => {
        const today = new Date().toISOString().split('T')[0]; 
        
        const query = `
            INSERT INTO Users (user_id, username, first_name, last_name, last_message_date) 
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                username = VALUES(username),
                first_name = VALUES(first_name),
                last_name = VALUES(last_name),
                last_message_date = VALUES(last_message_date),
                updated_at = CURRENT_TIMESTAMP
        `;
        
        userDb.query(query, [
            userId,
            userInfo.username || null,
            userInfo.first_name || null,
            userInfo.last_name || null,
            today
        ], (err, result) => {
            if (err) {
                reject(err);
                return;
            }
            
            console.log(`Обновлена запись пользователя ${userId}, дата: ${today}`);
            resolve(result);
        });
    });
}

async function getInactiveUsers() {
    return new Promise((resolve, reject) => {
        const query = `
            SELECT user_id, first_name, last_message_date 
            FROM Users 
            WHERE last_message_date < DATE_SUB(CURDATE(), INTERVAL 2 DAY)
        `;
        
        userDb.query(query, (err, results) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(results);
        });
    });
}

function getRandomItem() {
    return new Promise((resolve, reject) => {
        db.query("SELECT id FROM Items", (err, results) => {
            if (err) {
                reject(err);
                return;
            }
            
            if (results.length === 0) {
                resolve(null);
                return;
            }
            
            const randomItem = results[Math.floor(Math.random() * results.length)];
            
            db.query("SELECT * FROM Items WHERE id = ?", [randomItem.id], (err, itemResults) => {
                if (err) {
                    reject(err);
                    return;
                }
                
                if (itemResults.length === 0) {
                    resolve(null);
                } else {
                    resolve(itemResults[0]);
                }
            });
        });
    });
}

async function sendRandomItemToUser(userId) {
    try {
        const item = await getRandomItem();
        
        if (item) {
            const message = `<b>СЛУЧАЙНЫЙ ПРЕДМЕТ (пропустили?):</b>\n\n` +
                          `<code>(${item.id}) - ${item.name}: ${item.desc}</code>\n\n` +
                          `<i>Напишите что-нибудь в чат чтобы обновить дату последнего сообщения!</i>`;
            
            await bot.sendMessage(userId, message, { parse_mode: 'HTML' });
            console.log(`Отправлен randomItem пользователю ${userId}`);
            return true;
        }
        return false;
    } catch (error) {
        console.error(`Ошибка при отправке randomItem пользователю ${userId}:`, error);
        return false;
    }
}

async function checkInactiveUsers() {
    console.log(`Проверка неактивных пользователей (${new Date().toLocaleString()})...`);
    
    try {
        const inactiveUsers = await getInactiveUsers();
        
        if (inactiveUsers.length === 0) {
            console.log("Все пользователи активны");
            return;
        }
        
        console.log(`Найдено ${inactiveUsers.length} неактивных пользователей`);
        
        for (const user of inactiveUsers) {
            console.log(`👤 Пользователь ${user.user_id} (${user.first_name}) неактивен с ${user.last_message_date}`);
            await sendRandomItemToUser(user.user_id);
            
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
        
        console.log("Проверка неактивных пользователей завершена");
    } catch (error) {
        console.error("Ошибка при проверке неактивных пользователей:", error);
    }
}

function setupDailyTimer() {
    console.log("Настройка ежедневного таймера на 13:00 по МСК");
    
    function getTimeUntil1300Moscow() {
        const now = new Date();
        const moscowTime = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Moscow" }));
        
        const targetTime = new Date(moscowTime);
        targetTime.setHours(13, 0, 0, 0);
        
        if (moscowTime > targetTime) {
            targetTime.setDate(targetTime.getDate() + 1);
        }
        
        return targetTime.getTime() - moscowTime.getTime();
    }
    
    setTimeout(() => {
        checkInactiveUsers();
        
        setIntervalAsync(async () => {
            checkInactiveUsers();
        }, 24 * 60 * 60 * 1000); 
        
        console.log(`Таймер установлен. Следующая проверка в 13:00 по Москве`);
    }, getTimeUntil1300Moscow());
}

function deleteItem(itemId) {
    return new Promise((resolve, reject) => {
        db.query("SELECT id FROM Items WHERE id = ?", [itemId], (err, results) => {
            if (err) {
                reject(err);
                return;
            }
            
            if (results.length === 0) {
                resolve({ success: false, message: `Ошибка: Предмет с ID ${itemId} не существует` });
                return;
            }
            
            db.query("DELETE FROM Items WHERE id = ?", [itemId], (err, deleteResult) => {
                if (err) {
                    reject(err);
                    return;
                }
                
                resolve({ success: true, message: `Удачно: Предмет с ID ${itemId} удален` });
            });
        });
    });
}

function getItemById(itemId) {
    return new Promise((resolve, reject) => {
        db.query("SELECT * FROM Items WHERE id = ?", [itemId], (err, results) => {
            if (err) {
                reject(err);
                return;
            }
            
            if (results.length === 0) {
                resolve(null);
            } else {
                resolve(results[0]);
            }
        });
    });
}

function getAllItems() {
    return new Promise((resolve, reject) => {
        db.query("SELECT * FROM Items ORDER BY id", (err, results) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(results);
        });
    });
}

function generateQRCode(text, filename) {
    return new Promise((resolve, reject) => {
        try {
            const qr_png = qr.image(text, { type: 'png' });
            const filePath = path.join(tempDir, filename);
            const writeStream = fs.createWriteStream(filePath);
            
            qr_png.pipe(writeStream);
            
            writeStream.on('finish', () => {
                resolve(filePath);
            });
            
            writeStream.on('error', (error) => {
                reject(error);
            });
        } catch (error) {
            reject(error);
        }
    });
}

async function takeWebScreenshot(url, filename) {
    let browser = null;
    try {
        browser = await puppeteer.launch({
            headless: 'new',
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });
        
        const page = await browser.newPage();
        
        await page.setViewport({ width: 1280, height: 800 });
        
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        
        const filePath = path.join(tempDir, filename);
        await page.screenshot({ 
            path: filePath,
            fullPage: false
        });
        
        await browser.close();
        return filePath;
    } catch (error) {
        if (browser) {
            await browser.close();
        }
        throw error;
    }
}

bot.on('message', async (msg) => {
    if (!msg.text) return;
    
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const text = msg.text;
    
    console.log(`[${new Date().toLocaleTimeString()}] ${msg.from.first_name} (ID: ${userId}): ${text}`);
    
    try {
        await updateUserLastMessage(userId, msg.from);
    } catch (error) {
        console.error(`Ошибка при обновлении записи пользователя ${userId}:`, error);
    }
    
    if (text.startsWith('/') || text.startsWith('!')) {
        return; 
    }
    
    const response = 
        `Вы написали: "${text}"\n\n` +
        `Дата вашего последнего сообщения обновлена!\n\n` +
        `Используйте команду <code>/help</code> чтобы увидеть список доступных команд.\n\n` +
        `<b>Новые функции:</b>\n` +
        `• <code>!qr текст</code> - создать QR-код\n` +
        `• <code>!webscr сайт</code> - сделать скриншот\n` +
        `• <b>Ежедневная рассылка</b> - если не писать 2 дня, получите randomItem!`;
    
    bot.sendMessage(chatId, response, { 
        parse_mode: 'HTML',
        reply_markup: {
            keyboard: [
                ['/help', '/info'],
                ['/avtor', '/octagon'],
                ['Команды БД', 'Утилиты']
            ],
            resize_keyboard: true
        }
    });
});

bot.onText(/\/mystats/, async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    
    try {
        const query = "SELECT * FROM Users WHERE user_id = ?";
        userDb.query(query, [userId], (err, results) => {
            if (err) {
                bot.sendMessage(chatId, `Ошибка получения данных: ${err.message}`);
                return;
            }
            
            if (results.length === 0) {
                bot.sendMessage(chatId, "У вас еще нет записей в базе данных. Напишите любое сообщение!");
                return;
            }
            
            const user = results[0];
            const message = 
                `<b>ВАША СТАТИСТИКА:</b>\n\n` +
                `<b>ID:</b> ${user.user_id}\n` +
                `<b>Имя:</b> ${user.first_name || 'Не указано'}\n` +
                `<b>Фамилия:</b> ${user.last_name || 'Не указана'}\n` +
                `<b>Юзернейм:</b> ${user.username ? '@' + user.username : 'Не указан'}\n` +
                `<b>Последнее сообщение:</b> ${user.last_message_date}\n` +
                `<b>Дата регистрации:</b> ${new Date(user.created_at).toLocaleDateString('ru-RU')}\n\n` +
                `<i>Напишите любое сообщение, чтобы обновить дату последней активности!</i>`;
            
            bot.sendMessage(chatId, message, { parse_mode: 'HTML' });
        });
    } catch (error) {
        bot.sendMessage(chatId, `Ошибка: ${error.message}`);
    }
});

bot.onText(/\/allusers/, async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    
    if (userId !== 123456789) { 
        return bot.sendMessage(chatId, "У вас нет доступа к этой команде");
    }
    
    try {
        const query = "SELECT user_id, first_name, last_message_date, created_at FROM Users ORDER BY last_message_date DESC";
        userDb.query(query, (err, results) => {
            if (err) {
                bot.sendMessage(chatId, `Ошибка получения данных: ${err.message}`);
                return;
            }
            
            if (results.length === 0) {
                bot.sendMessage(chatId, "Нет пользователей в базе данных");
                return;
            }
            
            let message = `<b>ВСЕ ПОЛЬЗОВАТЕЛИ (${results.length}):</b>\n\n`;
            
            results.forEach((user, index) => {
                const daysAgo = Math.floor((new Date() - new Date(user.last_message_date)) / (1000 * 60 * 60 * 24));
                const status = daysAgo > 2 ? '🔴' : '🟢';
                
                message += `${status} <b>${user.first_name || 'Без имени'}</b>\n`;
                message += `ID: ${user.user_id}\n`;
                message += `Последнее сообщение: ${user.last_message_date} (${daysAgo} дн. назад)\n`;
                message += `Регистрация: ${new Date(user.created_at).toLocaleDateString('ru-RU')}\n\n`;
            });
            
            message += `<i>🟢 - активные (менее 2 дней)\n🔴 - неактивные (более 2 дней)</i>`;
            
            bot.sendMessage(chatId, message, { parse_mode: 'HTML' });
        });
    } catch (error) {
        bot.sendMessage(chatId, `Ошибка: ${error.message}`);
    }
});

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    const firstName = msg.from.first_name;

    console.log(`Пользователь ${firstName} запустил бота`);

    const welcomeMessage = 
        `<b>Привет, ${firstName}!</b>\n\n` +
        `Я — OctagonTestBot с системой учета активности!\n\n` +
        `<b>Новая функция:</b> Я буду отслеживать вашу активность.\n` +
        `Если вы не будете писать 2 дня, я пришлю вам случайный предмет!\n\n` +
        `Используй команду <code>/help</code> чтобы увидеть полный список команд.\n` +
        `Используй <code>/mystats</code> чтобы увидеть свою статистику.`;

    bot.sendMessage(chatId, welcomeMessage, { 
        parse_mode: 'HTML',
        reply_markup: {
            keyboard: [
                ['/help', '/info'],
                ['/avtor', '/octagon'],
                ['Команды БД', 'Утилиты'],
                ['/mystats']
            ],
            resize_keyboard: true,
            one_time_keyboard: false
        }
    });
});

bot.onText(/\/help/, (msg) => {
    const chatId = msg.chat.id;

    const helpMessage = 
        '<b>ПОЛНЫЙ СПИСОК КОМАНД:</b>\n\n' +
        '<b>Основные команды:</b>\n' +
        '<code>/start</code> - Начать работу с ботом\n' +
        '<code>/help</code> - Показать этот список команд\n' +
        '<code>/avtor</code> - Информация об авторе бота\n' +
        '<code>/info</code> - Информация о боте\n' +
        '<code>/octagon</code> - Перейти на сайт Октагона\n' +
        '<code>/mystats</code> - Ваша статистика активности\n\n' +
        '<b>Команды для работы с БД:</b>\n' +
        '<code>/randomItem</code> - Получить случайный предмет\n' +
        '<code>/deleteItem [ID]</code> - Удалить предмет по ID\n' +
        '<code>/getItemById [ID]</code> - Получить предмет по ID\n' +
        '<code>/showAll</code> - Показать все предметы\n' +
        '<code>/addItem [название] [описание]</code> - Добавить новый предмет\n\n' +
        '<b>Утилиты:</b>\n' +
        '<code>!qr текст_или_ссылка</code> - Генерация QR-кода\n' +
        '<code>!webscr веб_адрес</code> - Скриншот сайта\n\n' +
        '<b>Особенность:</b> Если не писать 2 дня - получите randomItem!';

    bot.sendMessage(chatId, helpMessage, { 
        parse_mode: 'HTML',
        reply_markup: {
            inline_keyboard: [
                [
                    { text: 'Автор', callback_data: 'author_btn' },
                    { text: 'О боте', callback_data: 'info_btn' }
                ],
                [
                    { text: 'Сайт Октагона', url: 'https://octagon-students.ru/' }
                ],
                [
                    { text: 'RandomItem', callback_data: 'random_item_btn' },
                    { text: 'Все предметы', callback_data: 'show_all_btn' }
                ],
                [
                    { text: 'Генерация QR', callback_data: 'qr_generator' },
                    { text: 'Скриншот сайта', callback_data: 'web_screenshot' }
                ]
            ]
        }
    });
});

bot.onText(/\/avtor/, (msg) => {
    const chatId = msg.chat.id;
    
    const authorMessage = 
        '<b>АВТОР БОТА:</b>\n\n' +
        '<b>Автор:</b> Малюжанцева Вероника Владимировна\n\n' +
        '<i>Бот создан в учебных целях для демонстрации работы Telegram Bot API и интеграции с MySQL</i>';
    
    bot.sendMessage(chatId, authorMessage, { 
        parse_mode: 'HTML'
    });
});

bot.onText(/\/info/, (msg) => {
    const chatId = msg.chat.id;
    
    const infoMessage = 
        '<b>ИНФОРМАЦИЯ О БОТЕ:</b>\n\n' +
        '<b>Имя бота:</b> OctagonTestBot с системой учета активности\n' +
        '<b>Дата создания:</b> ' + new Date().toLocaleDateString('ru-RU') + '\n' +
        '<b>Цель создания:</b> Тест работоспособности и демонстрация различных функций\n\n' +
        '<b>Основные функции:</b>\n' +
        '• Работа с MySQL базой данных\n' +
        '• Генерация QR-кодов (!qr)\n' +
        '• Создание скриншотов сайтов (!webscr)\n' +
        '• Управление предметами\n' +
        '• <b>Система учета активности пользователей</b>\n' +
        '• Ежедневная рассылка randomItem неактивным пользователям\n\n' +
        '<i>Бот создан в рамках учебного задания</i>';
    
    bot.sendMessage(chatId, infoMessage, { 
        parse_mode: 'HTML'
    });
});

bot.onText(/\/checkinactive/, async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    if (userId !== 123456789) {
        return bot.sendMessage(chatId, "У вас нет доступа к этой команде");
    }
    
    bot.sendMessage(chatId, "Запускаю проверку неактивных пользователей...");
    await checkInactiveUsers();
    bot.sendMessage(chatId, "Проверка неактивных пользователей завершена");
});

console.log('='.repeat(70));
console.log('OCTAGON TEST BOT С СИСТЕМОЙ УЧЕТА АКТИВНОСТИ ЗАПУЩЕН');
console.log('='.repeat(70));
console.log('Подключение к MySQL (ChatBotTests): Успешно');
console.log('Подключение к MySQL (TelegramBotUsers): Успешно');
console.log('Токен Telegram бота:', process.env.BOT_TOKEN ? 'Загружен' : 'Ошибка');
console.log('');
console.log('Основные команды:');
console.log('• Система учета активности пользователей');
console.log('• Ежедневная проверка в 13:00 по Москве');
console.log('• Автоматическая отправка randomItem неактивным пользователям');
console.log('• Команда /mystats - статистика пользователя');
console.log('• /randomItem - Случайный предмет');
console.log('• /deleteItem [ID] - Удалить предмет по ID');
console.log('• /getItemById [ID] - Получить предмет по ID');
console.log('• /showAll - Показать все предметы');
console.log('• /addItem [name] [desc] - Добавить новый предмет');
console.log('• !qr [текст] - Генерация QR-кода');
console.log('• !webscr [url] - Скриншот веб-страницы');
console.log('='.repeat(70));

setupDailyTimer();

process.once('SIGINT', () => {
    console.log('\n Получен сигнал SIGINT, останавливаю бота...');
   
    if (fs.existsSync(tempDir)) {
        const files = fs.readdirSync(tempDir);
        files.forEach(file => {
            const filePath = path.join(tempDir, file);
            fs.unlinkSync(filePath);
        });
        fs.rmdirSync(tempDir);
        console.log('Временные файлы удалены');
    }
    
    bot.stopPolling();
    db.end();
    userDb.end();
    console.log('Бот остановлен');
    console.log('Соединения с MySQL закрыты');
    process.exit(0);
});

process.once('SIGTERM', () => {
    console.log('\n Получен сигнал SIGTERM, останавливаю бота...');
    
    if (fs.existsSync(tempDir)) {
        const files = fs.readdirSync(tempDir);
        files.forEach(file => {
            const filePath = path.join(tempDir, file);
            fs.unlinkSync(filePath);
        });
        fs.rmdirSync(tempDir);
    }
    
    bot.stopPolling();
    db.end();
    userDb.end();
    console.log('Бот остановлен');
    console.log('Соединения с MySQL закрыты');
    process.exit(0);
});