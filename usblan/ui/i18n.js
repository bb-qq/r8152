'use strict';

function interfaceLocale(){
    let language;
    try{
        if(window.parent!==window){
            const desktop=window.parent;
            language=desktop.SYNO?.SDS?.Session?.lang;
            if(language==null || language==='' || language==='def')language=desktop.document.documentElement.lang;
        }
    }catch{
        // A cross-origin frame cannot read the DSM session.
    }
    return /^(ru|rus)([-_]|$)/i.test(language || '')?'ru-RU':'en-US';
}

const locale=interfaceLocale();
document.documentElement.lang=locale;
const russian={
    "Connection": "Подключение",
    "Power": "Питание",
    "Performance": "Производительность",
    "Statistics": "Статистика",
    "Diagnostics": "Диагностика",
    "MAC address": "MAC-адрес",
    "Speed and duplex": "Скорость и дуплекс",
    "TX queue length": "Длина очереди TX",
    "RX ring size": "Буфер RX",
    "RX interrupt coalescing": "Объединение прерываний RX",
    "Energy Efficient Ethernet (EEE)": "Энергосбережение Ethernet (EEE)",
    "EEE modes": "Режимы EEE",
    "USB power": "Питание USB",
    "USB suspend delay": "Задержка сна USB",
    "Allow USB wake-up": "Разрешить пробуждение по USB",
    "Receive PAUSE frames": "Принимать кадры PAUSE",
    "Send PAUSE frames": "Передавать кадры PAUSE",
    "Driver message mask": "Маска журнала драйвера",
    "RX checksum offload": "Контрольные суммы RX",
    "IPv4 TX checksum offload": "Контрольные суммы TX IPv4",
    "IPv6 TX checksum offload": "Контрольные суммы TX IPv6",
    "TX fragment lists": "Списки фрагментов TX",
    "IPv4 TCP segmentation offload (TSO)": "TCP-сегментация IPv4 (TSO)",
    "IPv6 TCP segmentation offload (TSO)": "TCP-сегментация IPv6 (TSO)",
    "Generic segmentation offload (GSO)": "Программная сегментация (GSO)",
    "Generic receive offload (GRO)": "Объединение пакетов (GRO)",
    "RX VLAN offload": "Обработка VLAN RX",
    "TX VLAN offload": "Обработка VLAN TX",
    "TX copy without caching": "Копирование TX без кеша",
    "10 Mbps, half duplex": "10 Мбит/с, полудуплекс",
    "10 Mbps, full duplex": "10 Мбит/с, дуплекс",
    "100 Mbps, half duplex": "100 Мбит/с, полудуплекс",
    "100 Mbps, full duplex": "100 Мбит/с, дуплекс",
    "1 Gbps, full duplex": "1 Гбит/с, дуплекс",
    "2.5 Gbps, full duplex": "2,5 Гбит/с, дуплекс",
    "Link state change": "Смена состояния линии",
    "Unicast packet": "Одноадресный пакет",
    "Multicast packet": "Многоадресный пакет",
    "Broadcast packet": "Широковещательный пакет",
    "1 Gbps": "1 Гбит/с",
    "2.5 Gbps": "2,5 Гбит/с",
    "100 Mbps": "100 Мбит/с",
    "10 Mbps": "10 Мбит/с",
    "Reverting in ": "Автоотмена через ",
    " s": " с",
    "Settings changed — ": "Изменено параметров — ",
    "USB adapter": "USB-адаптер",
    "Temporary settings": "Временные настройки",
    "No unique permanent MAC address. Settings are temporary and MAC editing is unavailable.": "Не удалось определить уникальный заводской MAC. Настройки временные, изменение MAC недоступно.",
    "1 Gbps, half duplex": "1 Гбит/с, полудуплекс",
    "5 Gbps, full duplex": "5 Гбит/с, дуплекс",
    "10 Gbps, full duplex": "10 Гбит/с, дуплекс",
    "5 Gbps": "5 Гбит/с",
    "10 Gbps": "10 Гбит/с",
    "Save": "Сохранить",
    "Apply": "Применить",
    "Revert": "Откатить",
    "Cancel": "Отмена",
    "Interface": "Интерфейс",
    "No IPv4 address": "Нет IPv4",
    "Factory default": "Заводской",
    "Random": "Случайный",
    "Bridge MAC address": "MAC моста",
    "bytes": "байт",
    "Link mode": "Режим подключения",
    "Auto-negotiation": "Автосогласование",
    "Select all speeds": "Выбрать все скорости",
    "The link partner advertises a lower maximum speed. Keep at least one common speed enabled.": "На другом конце линии заявлена меньшая максимальная скорость. Оставьте включённой хотя бы одну общую скорость.",
    "This port is the default gateway. Check your backup connection before changing settings.": "Этот порт используется как основной шлюз. Перед изменениями проверьте резервное подключение.",
    "Wake-on-LAN": "Пробуждение по сети",
    "Clear all events to disable Wake-on-LAN. Waking the NAS also requires USB power during sleep.": "Снимите все флажки событий, чтобы отключить Wake-on-LAN. Пробуждение NAS также зависит от питания USB в спящем режиме.",
    "Power saving": "Энергосбережение",
    "EEE status": "Состояние EEE",
    "Enabled, inactive": "Включено, не используется",
    "Active": "Активно",
    "Disabled": "Выключено",
    "Always on": "Не отключать",
    "Auto suspend": "Автоматический сон",
    "ms": "мс",
    "USB suspend applies only to this adapter. If the connection is unstable, keep USB power on.": "Сон USB действует только на этот адаптер. При нестабильном соединении оставьте питание включённым.",
    "Buffers and queues": "Буферы и очереди",
    "µs": "мкс",
    "Flow control": "Управление потоком",
    "Negotiated RX / TX": "Согласовано RX / TX",
    "no": "нет",
    "yes": "да",
    "Network offloading": "Разгрузка сетевого стека",
    "Some options depend on each other. Check the active settings after applying changes.": "Некоторые функции связаны между собой. После применения проверьте фактические значения.",
    "Receive": "Приём",
    "Transmit": "Передача",
    "Adapter temperature": "Температура адаптера",
    "Adapter temperature over the last 60 seconds": "Температура адаптера за последние 60 секунд",
    "Last minute": "Последняя минута",
    "Receive and transmit rates over the last 60 seconds": "Скорость приёма и передачи за последние 60 секунд",
    "bps": "бит/с",
    "Kbps": "кбит/с",
    "Mbps": "Мбит/с",
    "Gbps": "Гбит/с",
    "Now": "Сейчас",
    "Waiting for data…": "Ожидание замера…",
    "Sample at ": "Замер в ",
    "Counter": "Счётчик",
    "Bytes": "Байты",
    "B": "Б",
    "KB": "КБ",
    "MB": "МБ",
    "GB": "ГБ",
    "TB": "ТБ",
    "PB": "ПБ",
    "EB": "ЭБ",
    "Packets": "Пакеты",
    "Errors": "Ошибки",
    "Dropped": "Отброшено",
    "Realtek counters": "Счётчики Realtek",
    "Missed packets": "Пропущено",
    "CRC errors": "Ошибки CRC",
    "Alignment errors": "Ошибки выравнивания",
    "Broadcast packets": "Широковещательные",
    "Multicast packets": "Многоадресные",
    "Unicast packets": "Одноадресные",
    "Aborted transmissions": "Прервано передач",
    "TX buffer underruns": "Опустошение буфера TX",
    "Single collisions": "Одиночные коллизии",
    "Multiple collisions": "Повторные коллизии",
    "Totals since the interface started. Polling interval: 500 ms.": "Значения с момента запуска интерфейса. Интервал опроса — 500 мс.",
    " Updated at ": " Обновлено в ",
    " Last data at ": " Последние данные в ",
    "Driver": "Драйвер",
    " Mbps · ": " Мбит/с · ",
    "Bus": "Шина",
    "Factory MAC address": "Заводской MAC",
    "Advertised by adapter": "Заявлено адаптером",
    "Advertised by link partner": "На другом конце линии",
    "No data": "Нет данных",
    "Saved settings": "Сохранённые настройки",
    "Delete profile": "Удалить профиль",
    "Stop restoring settings on reconnect? Current settings will remain in effect until you disconnect the adapter.": "Отключить восстановление параметров при подключении? Текущие настройки сохранятся до отключения адаптера.",
    "No saved changes yet.": "Пока нет сохранённых изменений.",
    "Link status": "Состояние линии",
    "Driver version": "Версия драйвера",
    "Receive ring": "Буфер приёма",
    "Interrupt coalescing": "Объединение прерываний",
    "Adapter features": "Возможности адаптера",
    "All counters": "Все счётчики",
    "DSM returned HTTP ": "DSM вернула HTTP ",
    "Applying settings. DHCP renewal may take a few seconds after a MAC address change.": "Применяем настройки. При смене MAC обновление DHCP может занять несколько секунд.",
    " · full duplex": " · полный дуплекс",
    " · half duplex": " · полудуплекс",
    "Disconnected": "Нет соединения",
    "Check your connection. Save changes before the countdown ends or the service will restore the previous settings.": "Проверьте связь. Сохраните изменения до конца отсчёта, иначе служба вернёт прежние параметры.",
    " If the connection drops, refresh the window in 90 seconds.": " Если связь прервалась, обновите окно через 90 секунд.",
    "Select at least one link speed.": "Выберите хотя бы одну скорость.",
    "Enter a unicast MAC address in the format 02:12:34:56:78:9a.": "Укажите одноадресный MAC в формате 02:12:34:56:78:9a.",
    "off": "выкл.",
    "on": "вкл.",
    "The USB LAN connection may drop. Confirm the settings within 90 seconds of applying them.": "Связь через USB LAN может прерваться. После применения подтвердите настройки за 90 секунд.",
    "Loading settings…": "Чтение параметров…",
    "Refresh": "Обновить",
    "Adapter settings": "Настройки адаптера",
    "Enabled": "Включено",
    "Suspended": "Приостановлено",
    "Suspending": "Переход в сон",
    "Resuming": "Пробуждение",
    "Network error. Check your connection to DSM.": "Ошибка сети. Проверьте подключение к DSM.",
    "Could not read the DSM response.": "Не удалось прочитать ответ DSM.",
    "The port belongs to another network interface.": "Порт используется другим сетевым интерфейсом.",
    "The port is not connected to the expected Open vSwitch bridge.": "Порт не подключён к ожидаемому мосту Open vSwitch.",
    "The bridge has other ports. Changes are blocked.": "У моста есть другие порты. Изменения заблокированы.",
    "Invalid MAC address.": "Недопустимый MAC-адрес.",
    "Interface %s already uses this MAC address.": "Интерфейс %s уже использует этот MAC-адрес.",
    "The bridge has a custom MAC address. MAC address changes are disabled.": "У моста задан собственный MAC. Управление адресом отключено.",
    "The Open vSwitch bridge did not accept the new MAC address.": "Мост Open vSwitch не принял новый MAC.",
    "A different network port is selected.": "Выбран другой сетевой порт.",
    "Unsupported setting or value (%s).": "Недоступный параметр или значение (%s).",
    "Specify a USB suspend delay.": "Укажите задержку сна USB.",
    "Invalid value for %s.": "Недопустимое значение параметра %s.",
    "Could not read the profile.": "Ошибка чтения профиля.",
    "Invalid profile setting (%s).": "Ошибка профиля (%s).",
    "Some changes could not be reverted. ": "Не удалось полностью отменить изменения. ",
    "Previous settings restored.": "Восстановлены предыдущие параметры.",
    "No r8152 adapter found. Check the USB connection and driver.": "Адаптер r8152 не найден. Проверьте подключение USB и драйвер.",
    "There are no changes, or a previous change is awaiting confirmation.": "Нет изменений или предыдущая операция не подтверждена.",
    "Check the value of %s.": "Проверьте значение параметра %s.",
    "The confirmation period has expired.": "Время подтверждения истекло.",
    "The driver did not confirm the value of %s. Revert your changes.": "Драйвер не подтвердил значение %s. Отмените изменения.",
    "Profile saved.": "Профиль сохранён.",
    "Settings apply until the adapter is disconnected.": "Настройки действуют до отключения адаптера.",
    "Confirm or revert the pending changes first.": "Сначала подтвердите или отмените изменения.",
    "Profile deleted. Current settings are unchanged.": "Профиль удалён. Текущие параметры остались без изменений.",
    "Unknown operation.": "Неизвестная операция.",
    "Some profile settings could not be applied. ": "Профиль применён не полностью. ",
    "Error — ": "Ошибка — ",
    "DSM administrator privileges are required.": "Требуются права администратора DSM.",
    "Sign in to DSM as an administrator and refresh the page.": "Нужен вход в DSM с правами администратора. Обновите страницу DSM.",
    "Check the settings format.": "Проверьте формат настроек.",
    "USB LAN is unavailable. Check the r8152 package status.": "Служба USB LAN недоступна. Проверьте состояние пакета r8152.",
    "The USB LAN service did not respond.": "Нет ответа от службы USB LAN."
};

function t(english){
    return locale==='ru-RU' && Object.hasOwn(russian,english)?russian[english]:english;
}

const servicePrefixes=['Error — ','Some changes could not be reverted. ','Some profile settings could not be applied. '];
const serviceFormats=Object.keys(russian).filter(key=>key.includes('%s'));

function serviceMessage(message){
    if(locale!=='ru-RU' || message==null || message==='')return message;
    return message.split('\n').map(line=>{
        let prefix='';
        for(const start of servicePrefixes){
            if(line.startsWith(start)){
                prefix+=t(start);
                line=line.slice(start.length);
            }
        }
        for(const format of serviceFormats){
            const [start,end]=format.split('%s');
            if(line.startsWith(start) && line.endsWith(end)){
                const parameter=line.slice(start.length,line.length-end.length);
                return prefix+t(format).replace('%s',()=>parameter);
            }
        }
        return prefix+t(line);
    }).join('\n');
}
