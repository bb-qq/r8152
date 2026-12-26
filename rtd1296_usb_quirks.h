/* SPDX-License-Identifier: GPL-2.0-only */
#ifndef RTD1296_USB_QUIRKS_H
#define RTD1296_USB_QUIRKS_H

#include <linux/bitops.h>
#include <linux/device.h>
#include <linux/io.h>
#include <linux/of.h>
#include <linux/of_address.h>
#include <linux/usb.h>

/* Realtek RTD129x SoCs (DSM platform rtd1296) contain a DWC3 3.00a USB host
 * controller, which is affected by Synopsys STAR 9001415732 (cores up to
 * 3.30b): with several active SuperSpeed endpoints the scheduler may wrongly
 * enter park mode and overwrite pending requests in its cache. With this
 * driver the result is a TX path that stalls as soon as the NAS sends data.
 *
 * Mainline handles this in the dwc3 driver ("snps,parkmode-disable-ss-quirk").
 * The DSM kernel only builds the equivalent code for the RTD1619, so set the
 * bit here, before the interface carries any traffic.
 */
#define RTD129X_DWC3_GLOBALS		0x8100	/* 0xc100 on a standard DWC3 */
#define RTD129X_DWC3_GUCTL1		(RTD129X_DWC3_GLOBALS + 0x1c)
#define RTD129X_DWC3_GSNPSID		(RTD129X_DWC3_GLOBALS + 0x20)
#define DWC3_PARKMODE_DISABLE_SS	BIT(17)

static void rtl_rtd129x_disable_ss_park_mode(struct usb_device *udev)
{
	struct device *hc_dev = udev->bus ? udev->bus->controller : NULL;
	struct device *dwc3 = hc_dev ? hc_dev->parent : NULL;
	struct device *glue = dwc3 ? dwc3->parent : NULL;
	void __iomem *base;
	u32 id, val;

	if (!glue || !glue->of_node || !dwc3->of_node)
		return;

	if (!of_device_is_compatible(glue->of_node, "Realtek,rtd129x-dwc3-drd") &&
	    !of_device_is_compatible(glue->of_node, "Realtek,rtd129x-dwc3-u3h"))
		return;

	base = of_iomap(dwc3->of_node, 0);
	if (!base)
		return;

	/* GUCTL1 exists since 2.50a, the erratum is documented up to 3.30b */
	id = readl(base + RTD129X_DWC3_GSNPSID);
	if ((id >> 16) != 0x5533 || (id & 0xffff) < 0x250a ||
	    (id & 0xffff) > 0x330b)
		goto out;

	val = readl(base + RTD129X_DWC3_GUCTL1);
	if (!(val & DWC3_PARKMODE_DISABLE_SS)) {
		writel(val | DWC3_PARKMODE_DISABLE_SS,
		       base + RTD129X_DWC3_GUCTL1);
		dev_info(&udev->dev,
			 "%s: disabled SuperSpeed park mode, GUCTL1 0x%08x -> 0x%08x\n",
			 dev_name(dwc3), val,
			 readl(base + RTD129X_DWC3_GUCTL1));
	}

out:
	iounmap(base);
}

#endif /* RTD1296_USB_QUIRKS_H */
