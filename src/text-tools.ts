export const capitalizeFirstLetter = (str: string | null) =>
    (typeof str !== 'string' || !str)
        ? str
        : str.charAt(0).toUpperCase() + str.slice(1)
