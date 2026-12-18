(function () {
    'use strict';
    Ext.ns('SYNO.SDS.USBLan');
    const app = SYNO.SDS.USBLan;
    const root = '/webman/3rdparty/r8152/';
    const frame = suffix => ({
        tag: 'iframe', title: 'USB LAN', src: root + 'index.html' + (suffix ? suffix + '&v=@VERSION@' : '?v=@VERSION@'),
        style: 'border:0;width:100%;height:100%;display:block;background:white'
    });
    app.Application = Ext.extend(SYNO.SDS.AppInstance, {appWindowName: 'SYNO.SDS.USBLan.Window'});
    app.Window = Ext.extend(SYNO.SDS.AppWindow, {
        constructor: function (options) {
            this.appInstance = options.appInstance;
            const config = Ext.apply({
                layout: 'fit', showHelp: false, maximizable: true, resizable: true,
                width: 840, height: 610, minWidth: 480, minHeight: 420, border: false,
                items: [new Ext.Panel({border: false, html: frame('')})]
            }, options);
            app.Window.superclass.constructor.call(this, config);
        },
        ghost: function () {
            const iframe = this.el.dom.querySelector('iframe');
            if (iframe == null) return app.Window.superclass.ghost.apply(this, arguments);
            this.dragFrame = iframe;
            iframe.style.pointerEvents = 'none';
            return this.el;
        },
        unghost: function () {
            if (this.dragFrame == null) return app.Window.superclass.unghost.apply(this, arguments);
            this.dragFrame.style.pointerEvents = '';
            this.dragFrame = null;
            this.setPosition(this.el.getLeft(true), this.el.getTop(true));
        }
    });

    // DSM calls each tab when loading, validating and saving network settings.
    async function addTab(panel) {
        const network = SYNO.SDS.AdminCenter?.Network;
        if (typeof network?.EditTabPanel !== 'function' || (panel instanceof network.EditTabPanel) === false ||
            panel.usbLanChecked || /^(ovs_)?[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(panel.ifname) === false) return;
        panel.usbLanChecked = true;
        try {
            const response = await fetch(root + 'api.cgi', {
                method:'POST', headers:{'Content-Type':'application/json','X-USB-LAN':'1'},
                body:JSON.stringify({Action:'status',Port:panel.ifname})
            });
            const {State} = await response.json();
            if (panel.destroyed === true || panel.isDestroyed === true || !State ||
                [State.Device.Name, State.Device.Bridge].includes(panel.ifname) === false) return;
            panel.add(new Ext.Panel({
                title: 'USB LAN', border: false, bodyStyle: 'padding:0', html: frame('?port=' + panel.ifname),
                fillContent: Ext.emptyFn, isDirty: () => false, isValid: () => true,
                getWebAPIGetData: () => [], getWebAPISetData: () => []
            }));
            panel.doLayout();
        } catch (error) {
            console.warn('USB LAN', error);
        }
    }
    function register() {
        if (app.registered || !Ext.ComponentMgr?.all) return;
        app.registered = true;
        const collection = Ext.ComponentMgr.all;
        collection.on('add', function (index, panel) {
            if (panel?.ifname) setTimeout(() => addTab(panel), 0);
        });
        collection.each(panel => { if (panel.ifname) addTab(panel); });
    }
    app.NetworkTab = Ext.extend(SYNO.SDS.AppInstance, {initInstance: register});
    register();
})();
