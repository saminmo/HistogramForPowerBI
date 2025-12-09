#  Custom Histogram Visual for Power BI  
A fully customizable histogram visual developed using **Power BI Custom Visual SDK**, **TypeScript**, and **D3.js**.  
This visual supports advanced formatting options, custom bin sizes, manual bin width, tooltips, axis formatting, and unique key-based counting.


##  Features

###  Histogram Capabilities
- Automatic bin generation  
- Manual bin width (`binWidth`)  
- Custom number of bins (`binCount`)  
- Underflow and overflow bins  
- Distinct counting by group key (e.g., CustomerRef)  
- Weighted bin calculation based on measure value  

###  Customization
- Bar color  
- Data labels (font, color, size)  
- X and Y axis formatting  
- Display units (`K`, `M`, `B`, `Auto`)  
- Decimal precision  
- Axis titles (custom text, font, size)  

###  Additional Functionality
- Built-in tooltip using `powerbi-visuals-utils-tooltiputils`  
- Paging support for large datasets  
- RTL-friendly text (Persian labels supported)  
- D3-based rendering for maximum performance  



